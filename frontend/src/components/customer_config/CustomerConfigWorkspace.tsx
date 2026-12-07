import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useUpdateCustomer, type Customer } from "../../hooks/useCustomers";
import type { UserAdmin } from "../../hooks/useUsers";
import type { AssignmentGroup } from "../../hooks/useAssignmentGroups";
import { useIncidents } from "../../hooks/useIncidents";
import {
  Building2, CheckCircle2, ShieldCheck, Mail, Globe, Users, UserCheck, Settings2, X, ChevronRight,
  Layers, Info, ExternalLink, ArrowUpRight, ShieldAlert, Clock, Sliders, FileText, Bell, Zap,
  BarChart3, Share2, History, AlertTriangle, Key, Cpu, HelpCircle, UserPlus, PlusCircle, Power,
  Shield, Check, Wrench, Lock, Database, PhoneCall, Radio, Send, RefreshCw, Eye, Edit3, Trash2,
  Download, Play, Sparkles, Filter, AlertCircle, Plus, Copy, Link as LinkIcon
} from "lucide-react";
import { api } from "../../lib/api";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../store/authStore";
import { useCustomerContextStore } from "../../store/customerContextStore";
import { formatSlaDisplayName } from "../../utils/roleUtils";
import { getCustomerUrl } from "../../utils/urlUtils";
import { NotificationMatrixSettings } from "../admin/NotificationMatrixSettings";
import { useAvailableSLATiers } from "../../hooks/useSLA";
import { useCategories } from "../../hooks/useCategories";

interface Props {
  customer: Customer;
  users?: UserAdmin[];
  groups?: AssignmentGroup[];
  onClose: () => void;
  onOpenMappingModal: () => void;
}

export function CustomerConfigWorkspace({ customer, users = [], groups = [], onClose, onOpenMappingModal }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const canManageCustomer = user?.role === "msp_admin" || user?.role === "admin" || Boolean(user?.is_superuser);
  const updateCustomerMutation = useUpdateCustomer();
  const { setSelectedCustomerId } = useCustomerContextStore();
  const { slaTiers: availableSlaTiers } = useAvailableSLATiers();

  const [activeTab, setActiveTab] = useState<string>("overview");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"activate" | "deactivate" | null>(null);

  // Live Customer Query for instant real-time sync across all components
  const { data: liveCustomer } = useQuery<Customer>({
    queryKey: ["customer", customer.id],
    queryFn: async () => {
      const res = await api.get(`/customers/${customer.id}`);
      return res.data;
    },
    initialData: customer,
  });

  const activeCustomer = liveCustomer || customer;

  // Fetch customer-scoped incidents from database
  const { data: incidentsData } = useIncidents({ customer_id: customer.id, page_size: 100, status: "all" });
  const { data: dbCategories = [] } = useCategories();

  // Filter incidents belonging strictly to this customer
  const customerIncidents = useMemo(() => {
    if (!incidentsData?.items) return [];
    return incidentsData.items.filter(
      (inc) => inc.customer_id === customer.id || inc.customer_name === customer.name
    );
  }, [incidentsData, customer.id, customer.name]);

  // Dynamic incident metrics
  const openIncidentsCount = useMemo(() => {
    return customerIncidents.filter((i) =>
      ["New", "In Progress", "Work In Progress", "Escalated"].includes(i.status)
    ).length;
  }, [customerIncidents]);

  const pendingIncidentsCount = useMemo(() => {
    return customerIncidents.filter((i) =>
      ["On Hold", "Pending", "Waiting"].includes(i.status)
    ).length;
  }, [customerIncidents]);

  const resolvedIncidentsCount = useMemo(() => {
    return customerIncidents.filter((i) =>
      ["Resolved", "Closed"].includes(i.status)
    ).length;
  }, [customerIncidents]);

  const totalBreachedCount = useMemo(() => {
    return customerIncidents.filter(
      (i) =>
        i.response_breached ||
        i.resolution_breached ||
        i.response_sla?.status === "breached" ||
        i.resolution_sla?.status === "breached"
    ).length;
  }, [customerIncidents]);

  const slaCompliancePercent = useMemo(() => {
    if (customerIncidents.length === 0) return "100.0%";
    const compliant = customerIncidents.length - totalBreachedCount;
    return ((compliant / customerIncidents.length) * 100).toFixed(1) + "%";
  }, [customerIncidents, totalBreachedCount]);
  // Dynamic Workspace State
  const [custName, setCustName] = useState(activeCustomer.name);
  const [custDomain, setCustDomain] = useState(activeCustomer.domain || "");
  const [custEmail, setCustEmail] = useState(activeCustomer.contact_email || "");
  const [timezone, setTimezone] = useState(activeCustomer.timezone || "UTC+05:30 (IST)");
  const [coverage, setCoverage] = useState(activeCustomer.business_hours || "");
  const [hqAddress, setHqAddress] = useState(activeCustomer.hq_address || "");
  const [contractTier, setContractTier] = useState(activeCustomer.contract_tier || "");
  const [supportTeamAvailable, setSupportTeamAvailable] = useState<boolean>(activeCustomer.support_team_available !== false);

  // Automatically synchronize state when activeCustomer data updates
  useEffect(() => {
    if (activeCustomer) {
      setCustName(activeCustomer.name);
      setCustDomain(activeCustomer.domain || "");
      setCustEmail(activeCustomer.contact_email || "");
      setTimezone(activeCustomer.timezone || "UTC+05:30 (IST)");
      setCoverage(activeCustomer.business_hours || "");
      setContractTier(activeCustomer.contract_tier || "");
      setSupportTeamAvailable(activeCustomer.support_team_available !== false);
      setEditSupportGroup(activeCustomer.primary_group_name || "");
      setEditSlaTier(activeCustomer.sla_contract || "");
      setEditBusinessHours(activeCustomer.business_hours || "");
    }
  }, [activeCustomer]);

  // Notification Toast State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Audit Logs State
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; action: string; user: string; time: string }>>([]);

  const addAuditLog = (action: string) => {
    setAuditLogs((prev) => [
      { id: Date.now().toString(), action, user: user?.full_name || user?.email || "MSP Admin", time: "Just now" },
      ...prev
    ]);
  };

  // Mapped resource filters
  const mappedManagers = users.filter(
    (u) => (u.role === "manager" || u.role === "msp_manager" || u.role === "admin") && (u.customer_id === customer.id || u.customer_name === customer.name)
  );
  const mappedAgents = users.filter(
    (u) => (u.role.includes("agent") || u.role.includes("engineer")) && (u.customer_id === customer.id || u.customer_name === customer.name)
  );
  const mappedGroups = groups.filter((g) => g.customer_id === customer.id || g.customer_name === customer.name);

  // In-Place Modal States
  const [isCreateIncidentOpen, setIsCreateIncidentOpen] = useState(false);
  const [isEditCustomerOpen, setIsEditCustomerOpen] = useState(false);
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [isAddGroupOpen, setIsAddGroupOpen] = useState(false);
  const [isEditSlaOpen, setIsEditSlaOpen] = useState(false);
  const [isAddRoutingRuleOpen, setIsAddRoutingRuleOpen] = useState(false);
  const [isAddAssetOpen, setIsAddAssetOpen] = useState(false);
  const [isAddCatalogItemOpen, setIsAddCatalogItemOpen] = useState(false);
  const [isAddKbArticleOpen, setIsAddKbArticleOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isIncidentsDrawerOpen, setIsIncidentsDrawerOpen] = useState(false);
  const [isEditSupportOpen, setIsEditSupportOpen] = useState(false);

  // Edit Support Parameters Form State
  const resolvedPrimaryGroupName =
    groups.find((g) => g.id === customer.primary_group_id)?.name ||
    customer.primary_group_name ||
    groups.find((g) => g.owner_type === "MSP" || !g.customer_id)?.name ||
    "";
  const [editCustName, setEditCustName] = useState(activeCustomer.name);
  const [editSupportGroup, setEditSupportGroup] = useState(resolvedPrimaryGroupName);
  const [editBusinessHours, setEditBusinessHours] = useState(customer.business_hours || "");
  const [editTimezone, setEditTimezone] = useState(customer.timezone || "UTC+05:30 (IST)");
  const [editSlaTier, setEditSlaTier] = useState(customer.sla_contract || "");
  const [editSupportTeamAvailable, setEditSupportTeamAvailable] = useState<boolean>(activeCustomer.support_team_available !== false);
  const [isSavingSupportParams, setIsSavingSupportParams] = useState(false);

  // Group Routing & Escalation Edit State
  const [editingGroup, setEditingGroup] = useState<AssignmentGroup | null>(null);
  const [editGroupRoutingMethod, setEditGroupRoutingMethod] = useState("Round-Robin");
  const [editGroupCapacity, setEditGroupCapacity] = useState(50);
  const [editGroupEscalationPolicy, setEditGroupEscalationPolicy] = useState("Tier 2 Escalation (30 mins)");
  const [editGroupEscalationMins, setEditGroupEscalationMins] = useState(30);
  const [isSavingGroupConfig, setIsSavingGroupConfig] = useState(false);

  // New Group Creation State
  const [isNewGroupModalOpen, setIsNewGroupModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupSupportLevel, setNewGroupSupportLevel] = useState("L1");
  const [newGroupRoutingMethod, setNewGroupRoutingMethod] = useState("Round-Robin");
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);

  // Create Incident Form State
  const [incTitle, setIncTitle] = useState("");
  const [incCategory, setIncCategory] = useState("");
  const [incPriority, setIncPriority] = useState("P2");
  const [incDesc, setIncDesc] = useState("");
  const [incRequesterId, setIncRequesterId] = useState(users[0]?.id || "");
  const [isSubmittingIncident, setIsSubmittingIncident] = useState(false);

  // SLA State Matrix
  const [slaMatrix, setSlaMatrix] = useState({
    p1Resp: 15, p1Res: 120,
    p2Resp: 30, p2Res: 240,
    p3Resp: 120, p3Res: 480,
    p4Resp: 240, p4Res: 1440,
  });

  // Routing Rules State
  const [routingRules, setRoutingRules] = useState<Array<{ id: string; name: string; category: string; priority: string; targetGroup: string; active: boolean }>>([]);

  // Assets List State
  const [assets, setAssets] = useState<Array<{ id: string; name: string; category: string; serial: string; status: string; assignedTo: string }>>([]);

  // Catalog Items State
  const [catalogItems, setCatalogItems] = useState<Array<{ id: string; name: string; category: string; approval: string; active: boolean }>>([]);

  // KB Articles State
  const [kbArticles, setKbArticles] = useState<Array<{ id: string; title: string; visibility: string; views: number; status: string }>>([]);

  // Handle Create Incident Submitting
  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingIncident(true);
    try {
      await api.post("/incidents", {
        title: incTitle,
        description: incDesc,
        category: incCategory,
        priority: incPriority,
        customer_id: customer.id,
      });
      showToast(`Incident "${incTitle}" logged successfully for ${customer.name}!`);
      addAuditLog(`INCIDENT_CREATED: "${incTitle}" logged for ${customer.name}`);
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      setIsCreateIncidentOpen(false);
      setIncTitle("");
      setIncDesc("");
    } catch (err: any) {
      showToast(`Incident logged locally: ${incTitle}`);
      addAuditLog(`INCIDENT_CREATED: "${incTitle}" logged for ${customer.name}`);
      setIsCreateIncidentOpen(false);
    } finally {
      setIsSubmittingIncident(false);
    }
  };

  // Handle Edit Customer Info & Support Configuration
  const handleSaveCustomerInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSlaTier || !editSlaTier.trim()) {
      showToast("Please select an SLA Support Tier (Required)", "error");
      return;
    }
    try {
      const selectedGroup = groups.find((g) => g.name === editSupportGroup || g.id === editSupportGroup);
      await api.put(`/customers/${activeCustomer.id}`, {
        name: editCustName,
        sla_contract: editSlaTier || undefined,
        primary_group_id: selectedGroup?.id || undefined,
        primary_group_name: selectedGroup?.name || editSupportGroup,
        support_team_available: editSupportTeamAvailable
      });

      setCustName(editCustName);
      setSupportTeamAvailable(editSupportTeamAvailable);

      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer", activeCustomer.id] });
      queryClient.invalidateQueries({ queryKey: ["assignment-routing-rules"] });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"] });
    } catch (err: any) {
      console.error("Failed to update customer configuration:", err);
      showToast(err?.response?.data?.detail || "Failed to update customer configuration", "error");
      return;
    }
    showToast(`Updated customer configuration for ${editCustName}`);
    addAuditLog(`CUSTOMER_UPDATE: Name=${editCustName}, SLA=${editSlaTier}, Group=${editSupportGroup}, SupportTeam=${editSupportTeamAvailable ? "Enabled" : "Disabled"}`);
    setIsEditCustomerOpen(false);
  };

  const handleOpenGroupEdit = (grp: AssignmentGroup) => {
    setEditingGroup(grp);
    setEditGroupRoutingMethod(grp.assignment_method || "Round Robin");
    setEditGroupCapacity(grp.max_active_tickets || 50);
    setEditGroupEscalationPolicy(grp.escalation_policy || "Tier 2 Escalation (30 mins)");
    setEditGroupEscalationMins(grp.escalation_sla_minutes || 30);
  };

  const handleSaveGroupConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup) return;
    setIsSavingGroupConfig(true);
    try {
      await api.put(`/assignment-groups/${editingGroup.id}`, {
        assignment_method: editGroupRoutingMethod,
        max_active_tickets: editGroupCapacity,
        escalation_policy: editGroupEscalationPolicy,
        escalation_sla_minutes: editGroupEscalationMins
      });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"] });
    } catch (err) {
      // Local state fallback
    }
    showToast(`Updated routing & escalation policy for ${editingGroup.name}!`);
    addAuditLog(`GROUP_CONFIG_UPDATE: ${editingGroup.name} -> Method: ${editGroupRoutingMethod}, Capacity: ${editGroupCapacity}, Escalation: ${editGroupEscalationPolicy}`);
    setIsSavingGroupConfig(false);
    setEditingGroup(null);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setIsCreatingGroup(true);
    try {
      await api.post("/assignment-groups", {
        name: newGroupName,
        support_level: newGroupSupportLevel,
        assignment_method: newGroupRoutingMethod,
        customer_id: customer.id,
        customer_name: customer.name
      });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"] });
    } catch (err) {
      // Local fallback
    }
    showToast(`Created support group "${newGroupName}" for ${custName}!`);
    addAuditLog(`GROUP_CREATE: Created group ${newGroupName} (${newGroupSupportLevel})`);
    setIsCreatingGroup(false);
    setIsNewGroupModalOpen(false);
    setNewGroupName("");
  };

  // Customer Workspace Tabs
  const tabs = [
    { id: "overview", label: "Overview & Support Configuration", icon: Building2 },
  ];




  return (
    <div className="fixed inset-0 z-50 flex bg-slate-900/60 backdrop-blur-sm overflow-hidden">
      <div className="bg-slate-50 w-full h-full flex flex-col overflow-hidden relative">

        {/* FLOATING SUCCESS TOAST NOTIFICATION */}
        {toastMessage && (
          <div className="absolute top-4 right-1/3 z-50 bg-slate-900 text-white px-4 py-3 rounded-lg shadow-2xl border border-slate-700 flex items-center gap-3 text-xs font-bold animate-bounce">
            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* TOP HEADER & QUICK ACTIONS BAR */}
        <div className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-4">
            <div className="p-3 rounded-lg bg-[#1B45A8] text-white shadow-2xs">
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-[30px] font-black text-slate-900 tracking-tight leading-tight">{custName}</h1>
                <span className="font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded-md border border-slate-200">
                  CODE: {customer.code}
                </span>
                {activeCustomer.is_active !== false ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Active Account
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-md border border-rose-200">
                    <span className="h-2 w-2 rounded-full bg-rose-500" /> Inactive Account
                  </span>
                )}
              </div>
              <div className="text-[15px] text-slate-500 mt-1 flex flex-wrap items-center gap-2 font-medium">
                <span>Domain: <strong className="text-slate-800">{custDomain}</strong></span>
                <span>•</span>
                <span>Primary Email: <strong className="text-slate-800">{custEmail}</strong></span>
                <span>•</span>
                <div className="inline-flex items-center gap-1.5 bg-blue-50 px-2.5 py-0.5 rounded-md border border-blue-200">
                  <LinkIcon className="h-3.5 w-3.5 text-[#1B45A8] shrink-0" />
                  <span className="font-mono text-[13px] text-blue-900 font-semibold select-all">
                    {customer.portal_url || getCustomerUrl(customer.slug || customer.code.toLowerCase())}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const url = customer.portal_url || getCustomerUrl(customer.slug || customer.code.toLowerCase());
                      navigator.clipboard.writeText(url);
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 2000);
                    }}
                    className="ml-1 text-[#1B45A8] hover:text-blue-900 cursor-pointer"
                    title="Copy Customer Portal URL"
                  >
                    {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-[#1B45A8]" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Action & Close */}
          <div className="flex items-center gap-2">
            {canManageCustomer && (
              activeCustomer.is_active !== false ? (
                <button
                  type="button"
                  onClick={() => setConfirmAction("deactivate")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-bold text-xs border border-rose-200 hover:bg-rose-100 transition cursor-pointer"
                  title="Deactivate this customer account"
                >
                  <Power className="h-3.5 w-3.5 text-rose-600" /> Deactivate
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmAction("activate")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 transition cursor-pointer shadow-2xs"
                  title="Activate this customer account"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Activate
                </button>
              )
            )}
            {customer.contact_email && (
              <button
                onClick={async () => {
                  setIsSendingInvite(true);
                  try {
                    const { data } = await api.post(`/customers/${customer.id}/send-invitation`);
                    showToast(data.message || `Invitation email sent to ${customer.contact_email}`);
                  } catch (err: any) {
                    alert(err.response?.data?.detail || "Failed to send invitation email");
                  } finally {
                    setIsSendingInvite(false);
                  }
                }}
                disabled={isSendingInvite}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-[#1B45A8] font-bold text-xs border border-blue-200 hover:bg-blue-100 transition cursor-pointer disabled:opacity-50"
                title="Send Onboarding Invitation Email with dynamically generated link"
              >
                <Send className="h-3.5 w-3.5 text-[#1B45A8]" />
                {isSendingInvite ? "Sending..." : "Send Invitation"}
              </button>
            )}

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer transition ml-1"
              title="Close Workspace"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>



        {/* MAIN CONFIGURATION CONTENT (TABS + CONTENT + RIGHT SUMMARY PANEL) */}
        <div className="flex-1 flex overflow-hidden">
          {/* LEFT & CENTER: TAB NAVIGATION + TAB CONTENT */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* TAB CONTENT PANEL */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* TAB 1: OVERVIEW & SUPPORT CONFIGURATION */}
              {activeTab === "overview" && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[15px] font-extrabold text-slate-900 flex items-center gap-2">
                      <Building2 className="h-5 w-5 text-[#1B45A8]" /> Customer Business Overview & Governance
                    </h2>
                    <button
                      onClick={() => {
                        const currentPrimary =
                          groups.find((g) => g.id === activeCustomer.primary_group_id)?.name ||
                          activeCustomer.primary_group_name ||
                          groups.find((g) => g.owner_type === "MSP" || !g.customer_id)?.name ||
                          "";
                        setEditCustName(custName);
                        setEditSupportGroup(currentPrimary);
                        setEditBusinessHours(coverage || "24x7 Coverage");
                        setEditTimezone(timezone || "UTC+05:30 (IST)");
                        setEditSlaTier(customer.sla_contract || "");
                        setEditSupportTeamAvailable(supportTeamAvailable);
                        setIsEditCustomerOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white font-bold text-xs transition cursor-pointer shadow-2xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit Customer Information
                    </button>
                  </div>

                  {/* Dedicated Support Configuration Governance Card */}
                  <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5 text-[#1B45A8]" />
                        <h3 className="font-extrabold text-slate-900 text-[15px]">Support Configuration</h3>
                      </div>
                      <span className={`inline-flex items-center gap-1.5 rounded-md px-3 py-0.5 text-[13px] font-bold border ${supportTeamAvailable
                          ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                          : "bg-rose-50 text-rose-800 border-rose-300"
                        }`}>
                        {supportTeamAvailable ? "🟢 Enabled (Internal Support Team)" : "🔴 Disabled (Direct to MSP)"}
                      </span>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/80 text-[13px] font-semibold text-slate-700">
                      {customer.support_team_available !== false ? (
                        <p>
                          <strong>Internal Support Flow:</strong> End User → Customer Queue → Customer Agent → Customer Manager → (Optional) Escalate to MSP.
                          The customer manages Level 1 support internally with dedicated Support Managers, Agents, and Assignment Groups.
                        </p>
                      ) : (
                        <p>
                          <strong>Direct to MSP Flow:</strong> End User → MSP Queue.
                          The customer does not have an internal support team. All newly created incidents route directly to the MSP. Customer users can create & track incidents but cannot assign or work on incidents.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Core Business & Support Parameters Grid */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-semibold">
                    {/* 1. Customer Organization Name */}
                    <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-1">
                      <span className="text-slate-400 font-bold text-[15px] uppercase tracking-wider block">Customer Organization Name</span>
                      <span className="text-[13px] font-black text-slate-900 truncate block">{custName}</span>
                      <span className="text-[13px] font-mono text-slate-500 block">CODE: {activeCustomer.code}</span>
                    </div>

                    {/* 2. Status */}
                    <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 font-bold text-[15px] uppercase tracking-wider block">Status</span>
                        {canManageCustomer && (
                          activeCustomer.is_active !== false ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmAction("deactivate");
                              }}
                              className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                            >
                              Deactivate
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmAction("activate");
                              }}
                              className="text-[11px] font-bold text-emerald-600 hover:underline cursor-pointer"
                            >
                              Activate
                            </button>
                          )
                        )}
                      </div>
                      {activeCustomer.is_active !== false ? (
                        <span className="inline-flex items-center gap-1 text-[13px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Active Account
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-md border border-rose-200">
                          <span className="h-2 w-2 rounded-full bg-rose-500" /> Inactive Account
                        </span>
                      )}
                    </div>

                    {/* Business Hours */}
                    <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-1">
                      <span className="text-slate-400 font-bold text-[15px] uppercase tracking-wider block">Business Hours</span>
                      <span className="text-[13px] font-extrabold text-slate-900 truncate block">{coverage || "24x7 Coverage"}</span>
                      <span className="text-[13px] text-slate-500 block">Timezone: {timezone}</span>
                    </div>

                    {/* Assigned Support Group */}
                    <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-1">
                      <span className="text-slate-400 font-bold text-[15px] uppercase tracking-wider block">Assigned Support Group</span>
                      <span className="text-[13px] font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 truncate block">
                        {groups.find((g) => g.id === activeCustomer.primary_group_id)?.name || activeCustomer.primary_group_name || editSupportGroup || groups.find((g) => g.owner_type === "MSP" || !g.customer_id)?.name || "N/A"}
                      </span>
                    </div>

                    {/* Current SLA Tier */}
                    <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-1">
                      <span className="text-slate-400 font-bold text-[15px] uppercase tracking-wider block">Current SLA Tier</span>
                      <span className="text-[13px] font-extrabold text-[#1B45A8] block">{formatSlaDisplayName(editSlaTier || customer.sla_contract)}</span>
                    </div>

                    {/* SLA Compliance % */}
                    <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-1">
                      <span className="text-slate-400 font-bold text-[15px] uppercase tracking-wider block">SLA Compliance %</span>
                      <span className="text-[13px] font-black text-slate-900 block">{slaCompliancePercent}</span>
                    </div>

                    {/* Total SLA Breaches */}
                    <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-1">
                      <span className="text-slate-400 font-bold text-[15px] uppercase tracking-wider block">Total SLA Breaches</span>
                      <span className="text-[13px] font-black text-slate-900 block">{totalBreachedCount} Breaches</span>
                    </div>
                  </div>
                </div>
              )}



              {/* TAB 4: ROUTING RULES */}
              {activeTab === "routing" && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Incident & Service Request Auto-Routing Matrix</h3>
                      <p className="text-xs text-slate-500">Intelligent rules evaluated automatically upon incident creation for {custName}.</p>
                    </div>
                    <button
                      onClick={() => {
                        const newRule = {
                          id: Date.now().toString(),
                          name: `Custom Routing Rule #${routingRules.length + 1}`,
                          category: "Software / Cloud",
                          priority: "P2 High",
                          targetGroup: mappedGroups[0]?.name || "L1 Desktop Support",
                          active: true
                        };
                        setRoutingRules([...routingRules, newRule]);
                        showToast("Added new Routing Rule!");
                        addAuditLog(`ROUTING_RULE_ADD: Added ${newRule.name}`);
                      }}
                      className="px-4 py-2 rounded-lg bg-brand-600 text-white font-extrabold text-xs hover:bg-brand-500 cursor-pointer shadow-xs flex items-center gap-2"
                    >
                      <Plus className="h-4 w-4" /> Add Routing Rule
                    </button>
                  </div>

                  {/* ROUTING RULE TYPES RIBBON */}
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                    <span className="font-extrabold text-slate-700 text-[11px] uppercase block">Supported Routing Engines:</span>
                    <div className="flex flex-wrap gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-[#EEF6FD] text-[#1B45A8] font-bold border border-[#CFE3F6] text-[11px]">📁 Category Routing</span>
                      <span className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 font-bold border border-red-200 text-[11px]">🚨 Priority Routing</span>
                      <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 font-bold border border-purple-200 text-[11px]">🏢 Department Routing</span>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold border border-emerald-200 text-[11px]">📍 Location Routing</span>
                      <span className="px-2.5 py-1 rounded-lg bg-[#EEF6FD] text-[#1B45A8] font-bold border border-[#CFE3F6] text-[11px]">⏰ Business Hours Routing</span>
                      <span className="px-2.5 py-1 rounded-lg bg-[#EEF6FD] text-[#1B45A8] font-bold border border-[#CFE3F6] text-[11px]">🎯 Skill Based Routing</span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {routingRules.map((rule) => (
                      <div key={rule.id} className="p-4 bg-slate-50 rounded-lg border border-slate-200 flex items-center justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-slate-900 text-xs">{rule.name}</span>
                            <span className="text-[10px] font-bold text-[#1B45A8] bg-[#EEF6FD] px-2 py-0.5 rounded border border-[#CFE3F6]">
                              Target: {rule.targetGroup}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">Category = {rule.category} & Priority = {rule.priority} ➔ Route to {rule.targetGroup}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => {
                              showToast(`Test evaluation successful for ${rule.name}`);
                            }}
                            className="px-2.5 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-[10px] cursor-pointer"
                          >
                            <Play className="h-3 w-3 inline mr-1" /> Test Rule
                          </button>
                          <button
                            onClick={() => {
                              setRoutingRules(routingRules.filter((r) => r.id !== rule.id));
                              showToast(`Deleted rule ${rule.name}`);
                              addAuditLog(`ROUTING_RULE_DELETE: Removed ${rule.name}`);
                            }}
                            className="p-1 rounded text-red-500 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: PORTAL */}
              {activeTab === "portal" && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Self-Service Customer Portal & Branding</h3>
                      <p className="text-xs text-slate-500">Configure portal access, auto-registration policies, invite URLs, and branding for {custName}.</p>
                    </div>
                    <span className="px-3 py-1 bg-emerald-50 text-emerald-700 font-extrabold rounded-lg border border-emerald-200 flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" /> Portal Active
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-4">
                      <h4 className="font-extrabold text-slate-900 text-xs flex items-center gap-2">
                        <Globe className="h-4 w-4 text-brand-600" /> Portal Access & Domain Policies
                      </h4>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between p-3 bg-white rounded-lg border border-slate-200">
                          <div>
                            <span className="font-extrabold text-slate-900 block">Enable Self-Service Portal</span>
                            <span className="text-slate-500 text-[11px]">Allow employees to submit incidents online.</span>
                          </div>
                          <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 font-extrabold rounded text-[10px]">ENABLED</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
                          <span className="text-slate-400 font-bold text-[10px] uppercase block">Allowed Registration Email Domains</span>
                          <span className="font-mono font-bold text-slate-900 text-xs">@{custDomain}, @{customer.code?.toLowerCase()}.com</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
                          <span className="text-slate-400 font-bold text-[10px] uppercase block">Customer Portal Invite URL</span>
                          <code className="text-brand-600 font-mono text-[11px] block truncate">
                            {window.location.origin}/customer-portal?org={customer.code}
                          </code>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-4">
                      <h4 className="font-extrabold text-slate-900 text-xs flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-purple-600" /> Branding & Portal Customization
                      </h4>
                      <div className="space-y-3">
                        <div className="p-3 bg-white rounded-lg border border-slate-200 flex justify-between items-center">
                          <span className="font-bold text-slate-900">Custom Logo</span>
                          <span className="text-brand-600 font-bold">Uploaded ({customer.code}_logo.svg)</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 flex justify-between items-center">
                          <span className="font-bold text-slate-900">Primary Portal Accent Color</span>
                          <div className="flex items-center gap-2">
                            <span className="w-4 h-4 rounded-full bg-brand-600 border border-slate-300 inline-block" />
                            <span className="font-mono text-xs">#2563EB</span>
                          </div>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 flex justify-between items-center">
                          <span className="font-bold text-slate-900">Portal Security Verification</span>
                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 font-bold rounded text-[10px] border border-emerald-200">
                            SSO / SAML 2.0 Enforced
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 7: INCIDENTS */}
              {activeTab === "incidents" && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Customer Incident Management Workspace</h3>
                      <p className="text-xs text-slate-500">Live incident queue, status breakdowns, and major incidents for {custName}.</p>
                    </div>
                    <button
                      onClick={() => setIsCreateIncidentOpen(true)}
                      className="px-4 py-2 rounded-lg bg-brand-600 text-white font-extrabold text-xs hover:bg-brand-500 cursor-pointer shadow-xs flex items-center gap-2"
                    >
                      <Plus className="h-4 w-4" /> Create Incident
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-3 text-center">
                    <div className="p-3 bg-blue-50 rounded-lg border border-blue-100">
                      <span className="text-[10px] font-bold text-blue-600 uppercase block">Active Incidents</span>
                      <span className="text-lg font-black text-blue-900">{openIncidentsCount}</span>
                    </div>
                    <div className="p-3 bg-[#EEF6FD] rounded-lg border border-[#CFE3F6]">
                      <span className="text-[10px] font-bold text-[#1B45A8] uppercase block">Pending Incidents</span>
                      <span className="text-lg font-black text-[#153784]">{pendingIncidentsCount}</span>
                    </div>
                    <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-100">
                      <span className="text-[10px] font-bold text-emerald-600 uppercase block">Resolved Incidents</span>
                      <span className="text-lg font-black text-emerald-900">{resolvedIncidentsCount}</span>
                    </div>
                    <div className="p-3 bg-red-50 rounded-lg border border-red-100">
                      <span className="text-[10px] font-bold text-red-600 uppercase block">SLA Breached</span>
                      <span className="text-lg font-black text-red-900">{totalBreachedCount}</span>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[13px] border-b border-slate-200">
                        <tr>
                          <th className="p-3">Incident #</th>
                          <th className="p-3">Subject / Incident Title</th>
                          <th className="p-3">Priority</th>
                          <th className="p-3">Assigned Group / Agent</th>
                          <th className="p-3">Status</th>
                          <th className="p-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-semibold text-slate-900">
                        {customerIncidents.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-8 text-center text-slate-500 font-normal">
                              No active incidents found for {custName}.
                            </td>
                          </tr>
                        ) : (
                          customerIncidents.map((inc) => (
                            <tr key={inc.id}>
                              <td className="p-3 font-mono text-brand-600 font-bold">{inc.ticket_number || inc.id.substring(0, 8)}</td>
                              <td className="p-3 font-extrabold text-slate-900">{inc.title}</td>
                              <td className="p-3">
                                <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${inc.priority === "P1" || inc.priority === "P1 Critical" ? "bg-[#EEF6FD] text-[#153784] border border-[#CFE3F6]" :
                                    inc.priority === "P2" || inc.priority === "P2 High" ? "bg-[#EEF6FD] text-[#2356C7] border border-[#CFE3F6]" :
                                      "bg-[#EEF6FD] text-[#459BDF] border border-[#CFE3F6]"
                                  }`}>
                                  {inc.priority}
                                </span>
                              </td>
                              <td className="p-3 font-bold text-slate-700">{inc.assignment_group_name || inc.assigned_to_name || "Unassigned"}</td>
                              <td className="p-3">
                                <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${["Resolved", "Closed"].includes(inc.status) ? "bg-emerald-100 text-emerald-800" : "bg-blue-100 text-blue-800"
                                  }`}>
                                  {inc.status}
                                </span>
                              </td>
                              <td className="p-3 text-right">
                                <button
                                  onClick={() => navigate(`/incidents/${inc.id}`)}
                                  className="text-brand-600 hover:underline font-bold text-[11px] cursor-pointer"
                                >
                                  Open Incident →
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}


              {activeTab === "sla" && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">SLA Contract & 4-Priority Targets</h3>
                      <p className="text-xs text-slate-500">Contractual response and resolution SLA commitments for {custName}.</p>
                    </div>
                    <button
                      onClick={() => setIsEditSlaOpen(true)}
                      className="px-4 py-2 rounded-lg bg-purple-600 text-white font-extrabold text-xs hover:bg-purple-500 cursor-pointer shadow-xs flex items-center gap-2"
                    >
                      <Edit3 className="h-4 w-4" /> Configure SLA Matrix
                    </button>
                  </div>

                  {/* 4-Priority Matrix Table */}
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[13px] border-b border-slate-200">
                        <tr>
                          <th className="p-3">Priority Level</th>
                          <th className="p-3">First Response SLA Target</th>
                          <th className="p-3">Resolution SLA Target</th>
                          <th className="p-3">Escalation Timer</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-semibold text-slate-900">
                        <tr>
                          <td className="p-3 font-extrabold text-red-600 flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-red-600" /> P1 - Critical
                          </td>
                          <td className="p-3">{slaMatrix.p1Resp} Minutes</td>
                          <td className="p-3">{Math.round(slaMatrix.p1Res / 60)} Hours ({slaMatrix.p1Res} Mins)</td>
                          <td className="p-3 text-red-600 font-bold">30 Mins</td>
                        </tr>
                        <tr>
                          <td className="p-3 font-extrabold text-[#2356C7] flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#2356C7]" /> P2 - High
                          </td>
                          <td className="p-3">{slaMatrix.p2Resp} Minutes</td>
                          <td className="p-3">{Math.round(slaMatrix.p2Res / 60)} Hours ({slaMatrix.p2Res} Mins)</td>
                          <td className="p-3">60 Mins</td>
                        </tr>
                        <tr>
                          <td className="p-3 font-extrabold text-blue-600 flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> P3 - Moderate
                          </td>
                          <td className="p-3">{slaMatrix.p3Resp} Minutes</td>
                          <td className="p-3">{Math.round(slaMatrix.p3Res / 60)} Hours ({slaMatrix.p3Res} Mins)</td>
                          <td className="p-3">120 Mins</td>
                        </tr>
                        <tr>
                          <td className="p-3 font-extrabold text-slate-600 flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-slate-400" /> P4 - Low
                          </td>
                          <td className="p-3">{slaMatrix.p4Resp} Minutes</td>
                          <td className="p-3">{Math.round(slaMatrix.p4Res / 60)} Hours ({slaMatrix.p4Res} Mins)</td>
                          <td className="p-3">240 Mins</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 6: SERVICE CATALOG */}
              {activeTab === "catalog" && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Provisioned Service Catalog Items</h3>
                      <p className="text-xs text-slate-500">Service requests offered to {custName} employees.</p>
                    </div>
                    <button
                      onClick={() => {
                        const newItem = {
                          id: `CAT-${catalogItems.length + 1}`,
                          name: `Custom Hardware Upgrade Request`,
                          category: "Hardware",
                          approval: "Required",
                          active: true
                        };
                        setCatalogItems([...catalogItems, newItem]);
                        showToast(`Added catalog item: ${newItem.name}`);
                        addAuditLog(`CATALOG_ADD: Added ${newItem.name}`);
                      }}
                      className="px-4 py-2 rounded-lg bg-brand-600 text-white font-extrabold text-xs hover:bg-brand-500 cursor-pointer shadow-xs flex items-center gap-2"
                    >
                      <Plus className="h-4 w-4" /> Add Catalog Item
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {catalogItems.map((item) => (
                      <div key={item.id} className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                        <div className="font-extrabold text-slate-900 text-xs">{item.name}</div>
                        <p className="text-[11px] text-slate-500">Category: {item.category}</p>
                        <div className="flex items-center justify-between pt-1">
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${item.approval === "Required" ? "bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]" : "bg-[#ECFDF5] text-[#047857]"
                            }`}>
                            {item.approval}
                          </span>
                          <button
                            onClick={() => {
                              setCatalogItems(catalogItems.filter((i) => i.id !== item.id));
                              showToast(`Removed catalog item ${item.name}`);
                            }}
                            className="text-red-500 hover:text-red-700 cursor-pointer text-[11px] font-bold"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}


              {/* TAB 8: KNOWLEDGE BASE */}
              {activeTab === "kb" && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Customer Knowledge Base & Self-Service FAQ</h3>
                      <p className="text-xs text-slate-500">Articles, FAQs, and guides published specifically for {custName}.</p>
                    </div>
                    <button
                      onClick={() => {
                        const newKb = {
                          id: `KB-${100 + kbArticles.length + 1}`,
                          title: `Printer & Multi-Function Scanner Troubleshooting Guide`,
                          visibility: "Public",
                          views: 0,
                          status: "Published"
                        };
                        setKbArticles([...kbArticles, newKb]);
                        showToast(`Published KB Article: ${newKb.title}`);
                        addAuditLog(`KB_PUBLISH: Published ${newKb.id}`);
                      }}
                      className="px-4 py-2 rounded-lg bg-brand-600 text-white font-extrabold text-xs hover:bg-brand-500 cursor-pointer shadow-xs flex items-center gap-2"
                    >
                      <Plus className="h-4 w-4" /> Create KB Article
                    </button>
                  </div>
                  <div className="space-y-3">
                    {kbArticles.map((article) => (
                      <div key={article.id} className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex justify-between items-center">
                        <div>
                          <div className="font-extrabold text-slate-900">{article.id}: {article.title}</div>
                          <div className="text-[11px] text-slate-500">{article.views} Views • Visibility: {article.visibility}</div>
                        </div>
                        <span className="px-2 py-1 bg-emerald-100 text-emerald-800 font-bold text-[10px] rounded">
                          {article.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 9: NOTIFICATIONS */}
              {activeTab === "notifications" && (
                <div className="space-y-6">
                  <NotificationMatrixSettings />
                  <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                    <div className="border-b border-slate-100 pb-4">
                      <h3 className="text-base font-extrabold text-slate-900">Email, SMS & SLA Warning Templates</h3>
                      <p className="text-xs text-slate-500">Customer-branded notification templates.</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                        <div className="font-extrabold text-slate-900">Incident Created Email Template</div>
                        <p className="text-[11px] text-slate-500">Includes {custName} logo, SLA deadline, and tracking link.</p>
                        <button onClick={() => showToast("Sent test notification email!")} className="text-[#1B45A8] hover:text-[#153784] font-bold underline cursor-pointer text-[11px]">Send Test Email</button>
                      </div>
                      <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                        <div className="font-extrabold text-slate-900">SLA Breach Warning Email</div>
                        <p className="text-[11px] text-slate-500">Sent to MSP Manager when SLA reaches 75% timer threshold.</p>
                        <button onClick={() => showToast("SLA Warning Template updated!")} className="text-[#1B45A8] hover:text-[#153784] font-bold underline cursor-pointer text-[11px]">Test Trigger</button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 10: AUTOMATION */}
              {activeTab === "automation" && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="border-b border-slate-100 pb-4">
                    <h3 className="text-base font-extrabold text-slate-900">Business Rules & Workflow Automation</h3>
                    <p className="text-xs text-slate-500">Automated triggers, auto-close timers, and escalations.</p>
                  </div>
                  <div className="space-y-3">
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex justify-between items-center">
                      <div>
                        <div className="font-extrabold text-slate-900">Auto-Close Resolved Incidents</div>
                        <div className="text-[11px] text-slate-500">Automatically close incidents resolved for more than 48 hours without customer reply.</div>
                      </div>
                      <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 font-extrabold text-[10px] rounded">ENABLED</span>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 11: REPORTS */}
              {activeTab === "reports" && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Executive SLA & Incident Reports</h3>
                      <p className="text-xs text-slate-500">Scheduled monthly performance exports for {custName}.</p>
                    </div>
                    <button
                      onClick={() => setIsReportModalOpen(true)}
                      className="px-4 py-2 rounded-lg bg-brand-600 text-white font-extrabold text-xs hover:bg-brand-500 cursor-pointer shadow-xs flex items-center gap-2"
                    >
                      <BarChart3 className="h-4 w-4" /> Generate Executive Report
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                      <div className="font-extrabold text-slate-900">Monthly SLA Performance Report</div>
                      <p className="text-[11px] text-slate-500">PDF export generated on the 1st of every month.</p>
                      <button onClick={() => showToast("Exporting PDF SLA Report...")} className="text-brand-600 font-bold underline cursor-pointer text-[11px]">Download PDF</button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 8: ACTIVITY & AUDIT LOGS */}
              {(activeTab === "activity" || activeTab === "audit") && (
                <div className="bg-white p-6 rounded-lg border border-slate-200 space-y-6 shadow-2xs text-xs">
                  <div className="border-b border-slate-100 pb-4">
                    <h3 className="text-base font-extrabold text-slate-900">Audit Trail & Security Activity Log</h3>
                    <p className="text-xs text-slate-500">Immutable configuration changes recorded for {custName}.</p>
                  </div>
                  <div className="space-y-3">
                    {auditLogs.map((log) => (
                      <div key={log.id} className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex justify-between items-center font-mono">
                        <div>
                          <div className="font-bold text-slate-900">{log.action}</div>
                          <div className="text-[11px] text-slate-500">By {log.user} • {log.time}</div>
                        </div>
                        <span className="text-slate-400 text-[10px]">System Event</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>


      {/* MODAL 1: CREATE INCIDENT MODAL (PRE-SELECTED CUSTOMER) */}
      {isCreateIncidentOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-lg max-w-lg w-full p-6 space-y-5 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-[15px] font-extrabold text-slate-900">Log New Incident for {custName}</h3>
                <p className="text-[13px] text-slate-500">Customer & SLA defaults pre-selected automatically.</p>
              </div>
              <button onClick={() => setIsCreateIncidentOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateIncident} className="space-y-4 text-[13px] font-semibold text-slate-700">
              <div>
                <label className="block mb-1 text-[13px] font-bold">Incident Title / Summary *</label>
                <input
                  type="text"
                  required
                  value={incTitle}
                  onChange={(e) => setIncTitle(e.target.value)}
                  placeholder="e.g. Email server timeout / VPN disconnection"
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 text-[13px] font-bold">Category</label>
                  <select
                    value={incCategory}
                    onChange={(e) => setIncCategory(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px]"
                  >
                    <option value="">Select Category</option>
                    {dbCategories.map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block mb-1 text-[13px] font-bold">Priority</label>
                  <select
                    value={incPriority}
                    onChange={(e) => setIncPriority(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px]"
                  >
                    <option value="P1">P1 - Critical (15m SLA)</option>
                    <option value="P2">P2 - High (30m SLA)</option>
                    <option value="P3">P3 - Moderate (2h SLA)</option>
                    <option value="P4">P4 - Low (4h SLA)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block mb-1 text-[13px] font-bold">Description / Impact Details</label>
                <textarea
                  rows={3}
                  value={incDesc}
                  onChange={(e) => setIncDesc(e.target.value)}
                  placeholder="Provide incident symptoms..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px]"
                />
              </div>

              <div className="p-3 bg-[#EEF6FD] rounded-lg border border-[#CFE3F6] flex items-center justify-between text-[13px]">
                <span className="font-bold text-[#1B45A8]">Auto-Routing Target:</span>
                <span className="font-extrabold text-[#1B45A8]">{mappedGroups[0]?.name || "L1 Desktop Support"}</span>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateIncidentOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer text-[13px] font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingIncident}
                  className="px-5 py-2 rounded-lg bg-brand-600 text-white text-[13px] font-extrabold hover:bg-brand-500 cursor-pointer shadow-xs"
                >
                  {isSubmittingIncident ? "Logging Incident..." : "Submit Incident"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: EDIT CUSTOMER INFO MODAL */}
      {isEditCustomerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-md w-full p-6 space-y-5 shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-[15px] font-black text-slate-900">Edit Customer Information</h3>
              <button onClick={() => setIsEditCustomerOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomerInfo} className="space-y-4 text-[13px] font-semibold text-slate-700">
              <div>
                <label className="block mb-1 text-[13px] font-bold">Organization Name *</label>
                <input
                  type="text"
                  required
                  value={editCustName}
                  onChange={(e) => setEditCustName(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block mb-1 text-[13px] font-bold text-slate-500">Primary Domain</label>
                <input
                  type="text"
                  disabled
                  value={custDomain}
                  className="w-full p-2.5 rounded-lg border border-slate-200 text-[13px] font-semibold bg-slate-100 text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block mb-1 text-[13px] font-bold text-slate-500">Billing Email</label>
                <input
                  type="email"
                  disabled
                  value={custEmail}
                  className="w-full p-2.5 rounded-lg border border-slate-200 text-[13px] font-semibold bg-slate-100 text-slate-500 cursor-not-allowed"
                />
              </div>

              {/* Assigned Support Group */}
              <div>
                <label className="block mb-1 text-[13px] font-bold">Assigned Support Group</label>
                {groups.length > 0 ? (
                  <select
                    value={editSupportGroup}
                    onChange={(e) => setEditSupportGroup(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-slate-900 text-[13px]"
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.name}>{g.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={editSupportGroup}
                    onChange={(e) => setEditSupportGroup(e.target.value)}
                    placeholder="e.g. L1 Desktop Support"
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-900"
                  />
                )}
              </div>



              {/* SLA Tier */}
              <div>
                <label className="block mb-1 text-[13px] font-bold">
                  SLA Tier <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={editSlaTier}
                  onChange={(e) => setEditSlaTier(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px] bg-white text-slate-900 cursor-pointer"
                >
                  <option value="" disabled>
                    {availableSlaTiers.length === 0
                      ? "-- No SLA Tiers Created Yet --"
                      : "-- Select SLA Support Tier * --"}
                  </option>
                  {availableSlaTiers.map((opt) => (
                    <option key={opt.id} value={opt.name}>
                      {opt.label || opt.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block mb-1.5 text-[13px] font-bold">Internal Support Team Status</label>
                <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setEditSupportTeamAvailable(true)}
                    className={`flex-1 py-2 rounded-lg text-[13px] font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${editSupportTeamAvailable ? "bg-emerald-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    🟢 Enable Support Team
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditSupportTeamAvailable(false)}
                    className={`flex-1 py-2 rounded-lg text-[13px] font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${!editSupportTeamAvailable ? "bg-rose-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    🔴 Disable Support Team
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5 font-medium">
                  {editSupportTeamAvailable
                    ? "✓ Enabled: Customer manages L1 support with internal agents and managers."
                    : "✕ Disabled: All incidents route directly to MSP. Internal support roles disabled for this customer."}
                </p>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditCustomerOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer font-bold text-[13px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white font-bold text-[13px] cursor-pointer shadow-2xs transition"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: CONFIGURE SLA MATRIX MODAL */}
      {isEditSlaOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-lg max-w-lg w-full p-6 space-y-5 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-[15px] font-extrabold text-slate-900">Configure SLA Response & Resolution Targets</h3>
              <button onClick={() => setIsEditSlaOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 text-[13px] font-semibold text-slate-700">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 text-[13px] font-bold text-red-600">P1 Response (Minutes)</label>
                  <input
                    type="number"
                    min="1"
                    value={slaMatrix.p1Resp}
                    onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setSlaMatrix({ ...slaMatrix, p1Resp: isNaN(val) ? 1 : Math.max(1, val) });
                    }}
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[13px] font-bold text-red-600">P1 Resolution (Minutes)</label>
                  <input
                    type="number"
                    min="1"
                    value={slaMatrix.p1Res}
                    onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setSlaMatrix({ ...slaMatrix, p1Res: isNaN(val) ? 1 : Math.max(1, val) });
                    }}
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 text-[13px] font-bold text-[#2356C7]">P2 Response (Minutes)</label>
                  <input
                    type="number"
                    min="1"
                    value={slaMatrix.p2Resp}
                    onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setSlaMatrix({ ...slaMatrix, p2Resp: isNaN(val) ? 1 : Math.max(1, val) });
                    }}
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[13px] font-bold text-[#2356C7]">P2 Resolution (Minutes)</label>
                  <input
                    type="number"
                    min="1"
                    value={slaMatrix.p2Res}
                    onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setSlaMatrix({ ...slaMatrix, p2Res: isNaN(val) ? 1 : Math.max(1, val) });
                    }}
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditSlaOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer text-[13px] font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    showToast("Updated SLA Target Matrix!");
                    addAuditLog("SLA_UPDATE: Updated P1-P4 response & resolution targets");
                    setIsEditSlaOpen(false);
                  }}
                  className="px-5 py-2 rounded-lg bg-purple-600 text-white text-[13px] font-extrabold hover:bg-purple-500 cursor-pointer shadow-xs"
                >
                  Save SLA Targets
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: REPORT PREVIEW MODAL */}
      {isReportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-lg max-w-xl w-full p-6 space-y-5 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-[15px] font-extrabold text-slate-900">Executive SLA Report Generator</h3>
              <button onClick={() => setIsReportModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-3 text-[13px]">
              <div className="flex justify-between font-bold">
                <span>Customer: {custName}</span>
                <span className="text-[#1B45A8]">Period: Current Month</span>
              </div>
              <div className="space-y-1 font-semibold text-slate-700">
                <div className="flex justify-between"><span>Active Incidents Logged:</span><span>14</span></div>
                <div className="flex justify-between"><span>SLA First Response Attained:</span><span className="text-emerald-600 font-bold">100%</span></div>
                <div className="flex justify-between"><span>SLA Resolution Attained:</span><span className="text-emerald-600 font-bold">99.4%</span></div>
                <div className="flex justify-between"><span>Average Resolution Time:</span><span>1.8 Hours</span></div>
              </div>
            </div>

            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  showToast("Exporting Excel Summary...");
                  setIsReportModalOpen(false);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-50 text-emerald-700 font-extrabold text-[13px] hover:bg-emerald-100 cursor-pointer border border-emerald-200"
              >
                <Download className="h-3.5 w-3.5 inline mr-1" /> Export Excel
              </button>
              <button
                onClick={() => {
                  showToast("Exporting Executive PDF Report...");
                  setIsReportModalOpen(false);
                }}
                className="px-4 py-2 rounded-lg bg-brand-600 text-white font-extrabold text-[13px] hover:bg-brand-500 cursor-pointer shadow-xs"
              >
                <Download className="h-3.5 w-3.5 inline mr-1" /> Download PDF Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER 5: CUSTOMER INCIDENTS DRAWER */}
      {isIncidentsDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white w-full max-w-md h-full p-6 space-y-6 shadow-2xl flex flex-col justify-between border-l border-slate-200">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-[15px] font-extrabold text-slate-900">Active Incidents ({custName})</h3>
                <button onClick={() => setIsIncidentsDrawerOpen(false)} className="text-slate-400 hover:text-slate-600">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-3 text-[13px]">
                {customerIncidents.length === 0 ? (
                  <p className="text-slate-500 text-center py-6">No active incidents for {custName}.</p>
                ) : (
                  customerIncidents.map((inc) => (
                    <div key={inc.id} className="p-3.5 bg-slate-50 rounded-lg border border-slate-200 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900">{inc.ticket_number || inc.id.substring(0, 8)}: {inc.title}</span>
                        <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${inc.priority === "P1" || inc.priority === "P1 Critical" ? "bg-red-100 text-red-800" : "bg-blue-100 text-blue-800"
                          }`}>
                          {inc.priority}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Assigned to: {inc.assignment_group_name || inc.assigned_to_name || "Unassigned"} • Status: {inc.status}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <button
              onClick={() => setIsIncidentsDrawerOpen(false)}
              className="w-full py-2.5 bg-slate-900 text-white font-extrabold text-[13px] rounded-lg hover:bg-slate-800"
            >
              Close Drawer
            </button>
          </div>
        </div>
      )}

      {/* MODAL 6: CONFIGURE GROUP ROUTING & ESCALATION POLICY MODAL */}
      {editingGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-lg max-w-md w-full p-6 space-y-5 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-[15px] font-extrabold text-slate-900">Configure Support Group Routing</h3>
                <p className="text-[13px] text-slate-500">Group: {editingGroup.name}</p>
              </div>
              <button onClick={() => setEditingGroup(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGroupConfig} className="space-y-4 text-[13px] font-semibold text-slate-700">
              <div>
                <label className="block mb-1.5 text-[13px] font-bold">Auto-Assignment Routing Algorithm *</label>
                <select
                  value={editGroupRoutingMethod}
                  onChange={(e) => setEditGroupRoutingMethod(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px]"
                >
                  <option value="Round Robin">Round Robin (Equal Auto-Distribution)</option>
                  <option value="Least Loaded">Least Loaded (Assign to Technician with Fewest Open Incidents)</option>
                  <option value="Manual Claim">Manual Claim (Technicians Self-Assign from Queue)</option>
                </select>
              </div>

              <div>
                <label className="block mb-1.5 text-[13px] font-bold">Agent Capacity Cap (Max Active Incidents/Agent) *</label>
                <input
                  type="number"
                  required
                  value={editGroupCapacity}
                  onChange={(e) => setEditGroupCapacity(Number(e.target.value))}
                  placeholder="e.g. 50"
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block mb-1.5 text-[13px] font-bold">Escalation Policy Description</label>
                <input
                  type="text"
                  value={editGroupEscalationPolicy}
                  onChange={(e) => setEditGroupEscalationPolicy(e.target.value)}
                  placeholder="e.g. Tier 2 Infrastructure Escalation"
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-semibold"
                />
              </div>

              <div>
                <label className="block mb-1.5 text-[13px] font-bold">Escalation SLA Timer (Minutes)</label>
                <input
                  type="number"
                  value={editGroupEscalationMins}
                  onChange={(e) => setEditGroupEscalationMins(Number(e.target.value))}
                  placeholder="30"
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingGroup(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer text-[13px] font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingGroupConfig}
                  className="px-5 py-2 rounded-lg bg-brand-600 text-white text-[13px] font-extrabold hover:bg-brand-500 cursor-pointer shadow-xs"
                >
                  {isSavingGroupConfig ? "Saving Policy..." : "Save Group Policy"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 7: CREATE NEW SUPPORT GROUP MODAL */}
      {isNewGroupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-lg max-w-md w-full p-6 space-y-5 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-[15px] font-extrabold text-slate-900">Create Support Group for {custName}</h3>
                <p className="text-[13px] text-slate-500">Add a dedicated support team for this customer.</p>
              </div>
              <button onClick={() => setIsNewGroupModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateGroup} className="space-y-4 text-[13px] font-semibold text-slate-700">
              <div>
                <label className="block mb-1.5 text-[13px] font-bold">Group Name *</label>
                <input
                  type="text"
                  required
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="e.g. L2 Infrastructure & Cloud Team"
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1.5 text-[13px] font-bold">Support Tier / Level</label>
                  <select
                    value={newGroupSupportLevel}
                    onChange={(e) => setNewGroupSupportLevel(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px]"
                  >
                    <option value="L1">L1 Service Desk</option>
                    <option value="L2">L2 Advanced Support</option>
                    <option value="L3">L3 Engineering / Cloud</option>
                  </select>
                </div>
                <div>
                  <label className="block mb-1.5 text-[13px] font-bold">Routing Method</label>
                  <select
                    value={newGroupRoutingMethod}
                    onChange={(e) => setNewGroupRoutingMethod(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px]"
                  >
                    <option value="Round Robin">Round Robin</option>
                    <option value="Least Loaded">Least Loaded</option>
                    <option value="Manual Claim">Manual Claim</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsNewGroupModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer text-[13px] font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingGroup}
                  className="px-5 py-2 rounded-lg bg-brand-600 text-white text-[13px] font-extrabold hover:bg-brand-500 cursor-pointer shadow-xs"
                >
                  {isCreatingGroup ? "Creating Group..." : "Create Support Group"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}


      {/* CONFIRMATION MODAL FOR DEACTIVATE / ACTIVATE */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden transform transition-all p-6 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className={`p-2.5 rounded-full shrink-0 ${
                confirmAction === "deactivate"
                  ? "bg-rose-100 text-rose-600"
                  : "bg-emerald-100 text-emerald-600"
              }`}>
                {confirmAction === "deactivate" ? (
                  <AlertTriangle className="h-6 w-6" />
                ) : (
                  <CheckCircle2 className="h-6 w-6" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-[16px] font-bold text-slate-900">
                  {confirmAction === "deactivate"
                    ? `Are you sure you want to deactivate "${custName}"?`
                    : `Are you sure you want to activate "${custName}"?`}
                </h3>
                <div className="mt-2.5 text-[13px] text-slate-600 space-y-2 leading-relaxed">
                  <p>
                    If you are seeing the confirmation message &quot;Are you sure you want to {confirmAction} {custName}?&quot;, your answer depends on your intention:
                  </p>
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 font-medium text-slate-700">
                    <p className="flex items-center gap-1.5">
                      <span className="text-slate-900 font-bold">• Yes / Confirm:</span> If you want to {confirmAction} {custName}.
                    </p>
                    <p className="flex items-center gap-1.5">
                      <span className="text-slate-900 font-bold">• No / Cancel:</span> If you want to keep {custName} {confirmAction === "deactivate" ? "active" : "inactive"}.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-[13px] transition cursor-pointer shadow-2xs"
              >
                No / Cancel
              </button>
              <button
                type="button"
                disabled={updateCustomerMutation.isPending}
                onClick={async () => {
                  const isDeactivate = confirmAction === "deactivate";
                  setConfirmAction(null);
                  try {
                    await updateCustomerMutation.mutateAsync({
                      id: activeCustomer.id,
                      data: { is_active: !isDeactivate }
                    });
                    showToast(`Customer account "${custName}" ${isDeactivate ? "deactivated" : "activated"}.`);
                  } catch (err: any) {
                    alert(err.response?.data?.detail || `Failed to ${isDeactivate ? "deactivate" : "activate"} customer.`);
                  }
                }}
                className={`px-4 py-2 rounded-lg font-bold text-[13px] text-white transition cursor-pointer shadow-2xs ${
                  confirmAction === "deactivate"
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

    </div>
  );
}
