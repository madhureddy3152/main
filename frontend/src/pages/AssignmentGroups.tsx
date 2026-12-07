import React, { useState } from "react";
import { Link } from "react-router-dom";
import { formatIST } from "../utils/dateUtils";
import {
  useAssignmentGroups,
  useCreateAssignmentGroup,
  useUpdateAssignmentGroup,
  useDeleteAssignmentGroup,
  type AssignmentGroup,
  type MemberRoleAssignment
} from "../hooks/useAssignmentGroups";
import { useUsers } from "../hooks/useUsers";
import { useIncidents } from "../hooks/useIncidents";
import {
  UserCheck,
  Plus,
  Edit3,
  Trash2,
  Users as UsersIcon,
  ShieldCheck,
  GitFork,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  XCircle,
  Building2,
  UserPlus,
  UserMinus,
  Search,
  X,
  Layers,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  SearchX,
  AlertTriangle,
  AlertCircle
} from "lucide-react";
import { api } from "../lib/api";
import { useSupportLevels } from "../hooks/useSupportLevels";
import { SupportLevelsTab } from "../components/SupportLevelsTab";
import { RoutingRulesTab } from "../components/RoutingRulesTab";
import {
  useEscalationRules,
  useCreateEscalationRule,
  useUpdateEscalationRule,
  useToggleEscalationRule,
  useDeleteEscalationRule,
  type EscalationRule
} from "../hooks/useEscalationRules";
import { useCategories } from "../hooks/useCategories";
import { useRoutingRules } from "../hooks/useRoutingRules";
import { PaginationControl } from "../components/PaginationControl";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";

export function AssignmentGroups() {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);

  const groupParams = React.useMemo(() => {
    if (tierInfo.isMspUser || !user?.customer_id) {
      return { owner_type: "MSP" };
    }
    return { owner_type: "CUSTOMER", customer_id: user.customer_id };
  }, [tierInfo.isMspUser, user?.customer_id]);

  const { data: groups, isLoading } = useAssignmentGroups(groupParams);
  const { data: supportLevels } = useSupportLevels(true);
  const { data: allUsers } = useUsers();
  const userMap = React.useMemo(() => {
    const map = new Map<string, any>();
    (allUsers || []).forEach(u => {
      if (u.id) map.set(u.id, u);
    });
    return map;
  }, [allUsers]);
  const createGroup = useCreateAssignmentGroup();
  const updateGroup = useUpdateAssignmentGroup();
  const deleteGroup = useDeleteAssignmentGroup();

  const [mainTab, setMainTab] = useState<"groups" | "support_levels" | "routing_rules">("groups");

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"roster" | "rules" | "stats">("roster");

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [isAddManagerModalOpen, setIsAddManagerModalOpen] = useState(false);
  const [isAddEngineerModalOpen, setIsAddEngineerModalOpen] = useState(false);

  // Escalation Rules State & Hooks
  const createEscalationRule = useCreateEscalationRule();
  const updateEscalationRule = useUpdateEscalationRule();
  const toggleEscalationRule = useToggleEscalationRule();
  const deleteEscalationRule = useDeleteEscalationRule();

  const [isEscalationRuleModalOpen, setIsEscalationRuleModalOpen] = useState(false);
  const [editingEscalationRule, setEditingEscalationRule] = useState<EscalationRule | null>(null);
  const [ruleName, setRuleName] = useState("");
  const [ruleDesc, setRuleDesc] = useState("");
  const [ruleTriggerType, setRuleTriggerType] = useState("");
  const [ruleTriggerVal, setRuleTriggerVal] = useState<number | string>("");
  const [rulePriority, setRulePriority] = useState("");
  const [ruleCategory, setRuleCategory] = useState("");
  const [ruleSourceGroupId, setRuleSourceGroupId] = useState("");
  const [ruleTargetGroupId, setRuleTargetGroupId] = useState("");
  const [ruleStrategy, setRuleStrategy] = useState("");
  const [ruleIncreasePrio, setRuleIncreasePrio] = useState(false);
  const [ruleSLABehavior, setRuleSLABehavior] = useState("");
  const [ruleSLAScope, setRuleSLAScope] = useState("");

  // Group Form State
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [supportLevel, setSupportLevel] = useState("");
  const [supportLevelId, setSupportLevelId] = useState("");
  const [moduleType, setModuleType] = useState<"incident" | "problem" | "both">("incident");
  const [isActive, setIsActive] = useState(true);
  const [editingGroup, setEditingGroup] = useState<AssignmentGroup | null>(null);
  const [editGroupError, setEditGroupError] = useState<string | null>(null);
  const [createGroupError, setCreateGroupError] = useState<string | null>(null);
  const [escalationRuleError, setEscalationRuleError] = useState<string | null>(null);
  const [checkingActiveWork, setCheckingActiveWork] = useState(false);

  // Rules / Config Form State
  const [assignmentMethod, setAssignmentMethod] = useState("Manual Claim");
  const [maxActiveTickets, setMaxActiveTickets] = useState(50);
  const [escalationPolicy, setEscalationPolicy] = useState("L2 Engineering");

  // Selection States for Add Manager / Engineer Modals
  const [selectedManagerIds, setSelectedManagerIds] = useState<string[]>([]);
  const [selectedEngineerIds, setSelectedEngineerIds] = useState<string[]>([]);
  const [managerSearch, setManagerSearch] = useState("");
  const [engineerSearch, setEngineerSearch] = useState("");
  const [groupSearch, setGroupSearch] = useState("");
  const [groupPage, setGroupPage] = useState(1);
  const [groupPageSize, setGroupPageSize] = useState(10);
  const [groupSort, setGroupSort] = useState<{ field: string, order: "asc" | "desc" }>({ field: "name", order: "asc" });

  // Module Type & Toolbar Filters
  const [moduleFilter, setModuleFilter] = useState<"all" | "incident" | "problem">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [managerFilter, setManagerFilter] = useState<string>("all");

  const activeGroup = groups?.find((g) => g.id === selectedGroupId);

  const allGroupManagers = React.useMemo(() => {
    const list: Array<{ id: string; name: string }> = [];
    const seen = new Set<string>();
    (groups || []).forEach(g => {
      (g.managers || []).forEach(m => {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          list.push({ id: m.id, name: m.full_name || m.email });
        }
      });
    });
    return list;
  }, [groups]);

  const filteredGroups = React.useMemo(() => {
    if (!groups) return [];
    return groups.filter(g => {
      // Hide Problem Groups - Display only Incident Groups
      const mod = (g.module_type || "incident").toLowerCase();
      if (mod === "problem") return false;

      // 1. Module filter
      if (moduleFilter === "incident") {
        if (mod !== "incident") return false;
      }

      // 2. Status filter
      if (statusFilter === "active" && g.is_active === false) return false;
      if (statusFilter === "inactive" && g.is_active !== false) return false;

      // 3. Manager filter
      if (managerFilter !== "all") {
        const hasMgr = (g.managers || []).some(m => m.id === managerFilter);
        if (!hasMgr) return false;
      }

      // 4. Search query (matches group name, ID, support level, description, managers, employees/members by name, email, employee ID)
      if (groupSearch.trim()) {
        const q = groupSearch.trim().toLowerCase();
        const matchesName = (g.name || "").toLowerCase().includes(q);
        const matchesId = (g.id || "").toLowerCase().includes(q);
        const matchesLevel = (g.support_level || "").toLowerCase().includes(q);
        const matchesDesc = (g.description || "").toLowerCase().includes(q);

        // Check Managers (name, email, employee ID)
        const matchesMgr = (g.managers || []).some((m: any) => {
          const uObj = userMap.get(m.id);
          const name = (m.full_name || uObj?.full_name || "").toLowerCase();
          const email = (m.email || uObj?.email || "").toLowerCase();
          const empId = (m.employee_id || uObj?.employee_id || "").toLowerCase();
          return name.includes(q) || email.includes(q) || empId.includes(q);
        });

        // Check Members / Employees / Engineers / Team Leads (name, email, employee ID)
        const matchesMember = (g.members || []).some((m: any) => {
          const uid = m.user_id || m.user?.id || m.id;
          const uObj = uid ? userMap.get(uid) : null;
          const name = (m.user?.full_name || uObj?.full_name || "").toLowerCase();
          const email = (m.user?.email || uObj?.email || "").toLowerCase();
          const empId = (m.user?.employee_id || uObj?.employee_id || "").toLowerCase();
          return name.includes(q) || email.includes(q) || empId.includes(q);
        }) || (g.engineers || []).some((e: any) => {
          const uObj = userMap.get(e.id);
          const name = (e.full_name || uObj?.full_name || "").toLowerCase();
          const email = (e.email || uObj?.email || "").toLowerCase();
          const empId = (e.employee_id || uObj?.employee_id || "").toLowerCase();
          return name.includes(q) || email.includes(q) || empId.includes(q);
        }) || (g.team_leads || []).some((tl: any) => {
          const uObj = userMap.get(tl.id);
          const name = (tl.full_name || uObj?.full_name || "").toLowerCase();
          const email = (tl.email || uObj?.email || "").toLowerCase();
          const empId = (tl.employee_id || uObj?.employee_id || "").toLowerCase();
          return name.includes(q) || email.includes(q) || empId.includes(q);
        });

        // Also check any user directly assigned to this group in allUsers
        const matchesAssignedUser = (allUsers || []).some((u: any) => {
          const inGroup = u.assignment_group_id === g.id || u.problem_assignment_group_id === g.id;
          if (!inGroup) return false;
          const name = (u.full_name || "").toLowerCase();
          const email = (u.email || "").toLowerCase();
          const empId = (u.employee_id || "").toLowerCase();
          return name.includes(q) || email.includes(q) || empId.includes(q);
        });

        if (!matchesName && !matchesId && !matchesLevel && !matchesDesc && !matchesMgr && !matchesMember && !matchesAssignedUser) {
          return false;
        }
      }

      return true;
    });
  }, [groups, moduleFilter, statusFilter, managerFilter, groupSearch, allUsers, userMap]);

  const getUniqueMemberCount = (g: any) => {
    const mgrIds = new Set((g.managers || []).map((m: any) => m.id));
    const uniqueMemberIds = new Set<string>();
    (g.members || []).forEach((m: any) => {
      const uid = m.user_id || m.user?.id || m.id;
      if (uid && !mgrIds.has(uid)) uniqueMemberIds.add(uid);
    });
    return mgrIds.size + uniqueMemberIds.size;
  };

  const sortedGroups = React.useMemo(() => {
    return [...filteredGroups].sort((a, b) => {
      let aVal: any = a[groupSort.field as keyof AssignmentGroup];
      let bVal: any = b[groupSort.field as keyof AssignmentGroup];
      if (groupSort.field === "member_count") {
        aVal = getUniqueMemberCount(a);
        bVal = getUniqueMemberCount(b);
      }
      if (typeof aVal === "string") aVal = aVal.toLowerCase();
      if (typeof bVal === "string") bVal = bVal.toLowerCase();
      
      if (aVal < bVal) return groupSort.order === "asc" ? -1 : 1;
      if (aVal > bVal) return groupSort.order === "asc" ? 1 : -1;
      return 0;
    });
  }, [filteredGroups, groupSort]);

  const groupsPerPage = groupPageSize;
  const totalGroupPages = Math.ceil(sortedGroups.length / groupsPerPage) || 1;
  const paginatedGroups = sortedGroups.slice((groupPage - 1) * groupsPerPage, groupPage * groupsPerPage);

  React.useEffect(() => {
    setGroupPage(1);
  }, [groupSearch, groupSort]);


  const { data: escalationRules } = useEscalationRules(activeGroup?.id);
  const { data: categories } = useCategories();
  const { data: routingRules } = useRoutingRules();
  const { data: incidentRoutingRules } = useRoutingRules({ module_type: "incident" });
  const { data: problemRoutingRules } = useRoutingRules({ module_type: "problem" });

  // Selected Source Group for Category Filter context
  const selectedSourceGroup = groups?.find((g) => g.id === (ruleSourceGroupId || activeGroup?.id)) || activeGroup;

  // Helper: compute dynamic category options mapped to selectedSourceGroup
  // Helper: compute dynamic category options mapped to selectedSourceGroup
  const getAvailableCategoriesForGroup = (sourceGroup: AssignmentGroup | undefined) => {
    if (!sourceGroup) return [];

    const mappedNames = new Set<string>();

    // 1. Check Routing Rules mapped to this group
    if (routingRules && routingRules.length > 0) {
      routingRules.forEach((r) => {
        let isTarget = r.target_assignment_group_id === sourceGroup.id;
        if (!isTarget && (r as any).target_groups_json) {
          try {
            const parsed = JSON.parse((r as any).target_groups_json);
            if (Array.isArray(parsed) && parsed.some((g: any) => g.id === sourceGroup.id)) {
              isTarget = true;
            }
          } catch (e) { }
        }
        if (!isTarget && Array.isArray(r.target_groups)) {
          if (r.target_groups.some((g: any) => g.id === sourceGroup.id)) {
            isTarget = true;
          }
        }
        if (isTarget && r.category_name && r.category_name !== "*") {
          r.category_name.split(",").forEach((c) => {
            const trimmed = c.trim();
            if (trimmed && trimmed !== "*") {
              mappedNames.add(trimmed);
            }
          });
        }
      });
    }

    const options: { value: string; label: string }[] = [];

    // 2. If specific categories are routed to this group, show ONLY those categories
    if (mappedNames.size > 0) {
      mappedNames.forEach((name) => {
        options.push({ value: name, label: name });
      });
      return options;
    }

    // 3. If no specific routing rules restrict this group, show only the real categories from the database
    if (categories && categories.length > 0) {
      categories.forEach((cat) => {
        if (cat && cat.name) {
          options.push({ value: cat.name, label: cat.name });
        }
      });
    }

    return options;
  };

  const availableCategories = getAvailableCategoriesForGroup(selectedSourceGroup);

  const [queueFilter, setQueueFilter] = useState<"all" | "unassigned" | "assigned">("all");

  // Pagination State for Live Available Queue Stream
  const [liveQueuePage, setLiveQueuePage] = useState(1);
  const [liveQueuePageSize, setLiveQueuePageSize] = useState(10);

  const { data: groupTicketsData } = useIncidents({
    assignment_group_id: activeGroup?.id,
    page: liveQueuePage,
    page_size: liveQueuePageSize,
    unassigned_only: queueFilter === "unassigned" ? true : undefined,
    status: "active",
  });

  const paginatedDisplayedTickets = groupTicketsData?.items || [];
  const totalDisplayed = groupTicketsData?.total_count ?? paginatedDisplayedTickets.length;
  const totalQueuePages = groupTicketsData?.total_pages ?? (Math.ceil(totalDisplayed / liveQueuePageSize) || 1);
  const currentQueuePage = liveQueuePage;

  const unassignedTickets = paginatedDisplayedTickets.filter(t => !t.assigned_to_id && !t.assigned_to_name);
  const assignedTickets = paginatedDisplayedTickets.filter(t => t.assigned_to_id || t.assigned_to_name);
  const activeGroupTickets = paginatedDisplayedTickets;

  // Reset pagination when active assignment group or queue filter changes
  React.useEffect(() => {
    setLiveQueuePage(1);
  }, [activeGroup?.id, queueFilter]);

  const managersList = React.useMemo(() => {
    if (!allUsers || !activeGroup) return [];

    const groupCustId = activeGroup.customer_id;
    const groupModType = (activeGroup.module_type || "incident").toLowerCase().trim();

    return allUsers.filter((u) => {
      // 1. Organization Scope Isolation:
      // If group is customer-scoped, user MUST belong to the same customer.
      // If group is MSP-scoped (customer_id is null/empty), user MUST belong to MSP (customer_id is null/empty).
      if (groupCustId) {
        if (u.customer_id !== groupCustId) return false;
      } else {
        if (u.customer_id) return false;
      }

      if (u.is_active === false) return false;

      const r = (u.role || "").toLowerCase().trim();
      const modRoles = Array.isArray(u.module_roles)
        ? u.module_roles.map((mr: string) => String(mr).toLowerCase().trim())
        : [];

      // 2. Module Type Filtering:
      // If Problem group: ONLY show Problem Managers
      if (groupModType === "problem") {
        return (
          r === "problem_manager" ||
          r === "problemmanager" ||
          modRoles.includes("problem_manager") ||
          modRoles.includes("problemmanager")
        );
      }

      // If Incident group: ONLY show Incident Managers
      if (groupModType === "incident") {
        return (
          ["manager", "msp_manager", "incident_manager"].includes(r) ||
          r === "incidentmanager" ||
          modRoles.includes("incident_manager") ||
          modRoles.includes("incidentmanager") ||
          modRoles.includes("manager")
        );
      }

      // If "both" module type:
      return (
        ["manager", "msp_manager", "incident_manager", "problem_manager"].includes(r) ||
        modRoles.some((mr: string) => ["manager", "incident_manager", "problem_manager"].includes(mr))
      );
    });
  }, [allUsers, activeGroup]);

  const engineersList = React.useMemo(() => {
    if (!allUsers || !activeGroup) return [];

    const groupCustId = activeGroup.customer_id;
    const groupModType = (activeGroup.module_type || "incident").toLowerCase().trim();

    return allUsers.filter((u) => {
      // 1. Organization Scope Isolation:
      // If group is customer-scoped, user MUST belong to the same customer.
      // If group is MSP-scoped (customer_id is null/empty), user MUST belong to MSP (customer_id is null/empty).
      if (groupCustId) {
        if (u.customer_id !== groupCustId) return false;
      } else {
        if (u.customer_id) return false;
      }

      if (u.is_active === false) return false;

      const r = (u.role || "").toLowerCase().trim();
      const modRoles = Array.isArray(u.module_roles)
        ? u.module_roles.map((mr: string) => String(mr).toLowerCase().trim())
        : [];

      // 2. Module Type Filtering:
      // If Problem group: ONLY show Problem Agents (e.g. problem_agent, problem_agent_l1, etc.)
      if (groupModType === "problem") {
        return (
          r === "problem_agent" ||
          r.startsWith("problem_agent_") ||
          r === "problemagent" ||
          r.startsWith("problemagent") ||
          modRoles.includes("problem_agent") ||
          modRoles.some((mr: string) => mr.startsWith("problem_agent_") || mr.startsWith("problemagent"))
        );
      }

      // If Incident group: ONLY show Incident Agents (e.g. agent, incident_agent_l1, l1_agent, etc.)
      if (groupModType === "incident") {
        return (
          ["agent", "l1_agent", "l2_engineer", "l3_engineer", "engineer", "service_desk"].includes(r) ||
          r.startsWith("incident_agent_") ||
          r.startsWith("incidentagent") ||
          modRoles.includes("agent") ||
          modRoles.some((mr: string) => mr.startsWith("incident_agent_") || mr.startsWith("incidentagent"))
        );
      }

      // If "both" module type:
      return (
        ["agent", "l1_agent", "l2_engineer", "l3_engineer", "engineer", "service_desk", "problem_agent"].includes(r) ||
        r.startsWith("incident_agent_") ||
        r.startsWith("problem_agent_") ||
        modRoles.some((mr: string) => mr.startsWith("incident_agent_") || mr.startsWith("problem_agent_"))
      );
    });
  }, [allUsers, activeGroup]);

  // Populate form state when active group changes
  React.useEffect(() => {
    if (activeGroup) {
      setName(activeGroup.name || "");
      setDescription(activeGroup.description || "");
      setSupportLevel(activeGroup.support_level || "L1");
      setSupportLevelId(activeGroup.support_level_id || "");
      setModuleType(activeGroup.module_type || "incident");
      setIsActive(activeGroup.is_active ?? true);
      setAssignmentMethod(activeGroup.assignment_method || "Manual Claim");
      setMaxActiveTickets(activeGroup.max_active_tickets ?? 50);
      setEscalationPolicy(activeGroup.escalation_policy || "L2 Engineering");
    }
  }, [activeGroup?.id, activeGroup?.assignment_method, activeGroup?.max_active_tickets]);

  const openEscalationRuleModal = (rule?: EscalationRule) => {
    if (rule) {
      setEditingEscalationRule(rule);
      setRuleName(rule.name);
      setRuleDesc(rule.description || "");
      setRuleTriggerType(rule.trigger_type || "");
      setRuleTriggerVal(rule.trigger_value ?? "");
      setRulePriority(rule.priority || "");
      setRuleCategory(rule.category || "");
      setRuleSourceGroupId(rule.source_group_id || "");
      setRuleTargetGroupId(rule.target_group_id || "");
      setRuleStrategy(rule.assignment_strategy || "");
      setRuleIncreasePrio(rule.increase_priority || false);
      setRuleSLABehavior(rule.sla_behavior || "");
      setRuleSLAScope(rule.sla_scope || "");
    } else {
      setEditingEscalationRule(null);
      setRuleName("");
      setRuleDesc("");
      setRuleTriggerType("");
      setRuleTriggerVal("");
      setRulePriority("");
      setRuleCategory("");
      setRuleSourceGroupId(activeGroup?.id || "");
      setRuleTargetGroupId("");
      setRuleStrategy("");
      setRuleIncreasePrio(false);
      setRuleSLABehavior("");
      setRuleSLAScope("");
    }
    setEscalationRuleError(null);
    setIsEscalationRuleModalOpen(true);
  };

  const handleEscalationRuleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setEscalationRuleError(null);
    if (!ruleName.trim()) {
      setEscalationRuleError("Rule Name is mandatory. Please enter a rule name.");
      return;
    }
    if (!ruleTriggerType) {
      setEscalationRuleError("Trigger Condition is mandatory. Please select a condition.");
      return;
    }
    if (ruleTriggerVal === "" || ruleTriggerVal === null || ruleTriggerVal === undefined) {
      setEscalationRuleError(ruleTriggerType === "time_before_breach" ? "Please enter a trigger value between 1% and 100%." : "Please enter a trigger value in minutes.");
      return;
    }
    const valNum = Number(ruleTriggerVal);
    if (isNaN(valNum) || valNum < 1 || (ruleTriggerType === "time_before_breach" && valNum > 100)) {
      setEscalationRuleError(ruleTriggerType === "time_before_breach" ? "Trigger value (% of SLA) must be between 1 and 100%." : "Trigger value must be at least 1 minute.");
      return;
    }

    if (!rulePriority) {
      setEscalationRuleError("Priority Filter is mandatory. Please select a priority scope.");
      return;
    }

    if (!ruleCategory) {
      setEscalationRuleError("Category Filter is mandatory. Please select a category scope.");
      return;
    }

    if (!ruleTargetGroupId) {
      setEscalationRuleError("Target Next Assignment Group is mandatory. Please select the next group.");
      return;
    }

    const payload = {
      name: ruleName.trim(),
      description: ruleDesc || undefined,
      trigger_type: ruleTriggerType,
      trigger_value: valNum,
      priority: rulePriority,
      category: ruleCategory,
      source_group_id: ruleSourceGroupId || activeGroup?.id || undefined,
      target_group_id: ruleTargetGroupId,
      assignment_strategy: ruleStrategy || undefined,
      increase_priority: ruleIncreasePrio,
      sla_behavior: ruleSLABehavior || undefined,
      sla_scope: ruleSLAScope || undefined,
      is_active: true
    };

    if (editingEscalationRule) {
      updateEscalationRule.mutate({ id: editingEscalationRule.id, updates: payload }, {
        onSuccess: () => {
          setEscalationRuleError(null);
          setIsEscalationRuleModalOpen(false);
        },
        onError: (err: any) => {
          setEscalationRuleError(err?.response?.data?.detail || "Failed to update auto transfer rule.");
        }
      });
    } else {
      createEscalationRule.mutate(payload, {
        onSuccess: () => {
          setEscalationRuleError(null);
          setIsEscalationRuleModalOpen(false);
        },
        onError: (err: any) => {
          setEscalationRuleError(err?.response?.data?.detail || "Failed to create auto transfer rule.");
        }
      });
    }
  };

  // Open Create Modal
  const openCreateModal = () => {
    setCreateGroupError(null);
    setName("");
    setDescription("");
    setModuleType(moduleFilter === "problem" ? "problem" : "incident");
    setSupportLevel(supportLevels?.[0]?.level_code || "L1");
    setSupportLevelId(supportLevels?.[0]?.id || "");
    setAssignmentMethod("Manual Claim");
    setIsActive(true);
    setSelectedManagerIds([]);
    setSelectedEngineerIds([]);
    setIsCreateModalOpen(true);
  };

  // Open Edit Details Modal
  const openEditModal = () => {
    if (!activeGroup) return;
    setEditingGroup(activeGroup);
    setEditGroupError(null);
    setCheckingActiveWork(false);
    setName(activeGroup.name);
    setDescription(activeGroup.description || "");
    setSupportLevel(activeGroup.support_level || "L1");
    setSupportLevelId(activeGroup.support_level_id || "");
    setModuleType((activeGroup.module_type as any) || "incident");
    setAssignmentMethod(activeGroup.assignment_method || "Manual Claim");
    setIsActive(activeGroup.is_active ?? true);
    setSelectedManagerIds(Array.from(new Set((activeGroup.managers || []).map(m => m.id).filter(Boolean))));
    setSelectedEngineerIds(Array.from(new Set((activeGroup.members || []).map(m => m.user_id || m.user?.id || (m as any).id).filter(Boolean))));
    setIsEditModalOpen(true);
  };

  // Open Edit Details Modal for a specific group from table row
  const openEditModalForGroup = (g: AssignmentGroup, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingGroup(g);
    setEditGroupError(null);
    setCheckingActiveWork(false);
    setSelectedGroupId(g.id);
    setName(g.name);
    setDescription(g.description || "");
    setSupportLevel(g.support_level || "L1");
    setSupportLevelId(g.support_level_id || "");
    setModuleType((g.module_type as any) || "incident");
    setAssignmentMethod(g.assignment_method || "Manual Claim");
    setIsActive(g.is_active ?? true);
    setSelectedManagerIds(Array.from(new Set((g.managers || []).map(m => m.id).filter(Boolean))));
    setSelectedEngineerIds(Array.from(new Set((g.members || []).map(m => m.user_id || m.user?.id || (m as any).id).filter(Boolean))));
    setIsEditModalOpen(true);
  };

  // Handle Delete group from table row
  const handleDeleteGroup = (g: AssignmentGroup, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm(`Delete assignment group '${g.name}'?`)) {
      deleteGroup.mutate(g.id, {
        onSuccess: () => {
          if (selectedGroupId === g.id) {
            setSelectedGroupId(null);
          }
        },
        onError: (err: any) => {
          alert(err?.response?.data?.detail || `Failed to delete assignment group '${g.name}'.`);
        }
      });
    }
  };

  // Open Rules Modal
  const openRulesModal = () => {
    if (!activeGroup) return;
    setAssignmentMethod(activeGroup.assignment_method || "Manual Claim");
    setMaxActiveTickets(activeGroup.max_active_tickets ?? 50);
    setEscalationPolicy(activeGroup.escalation_policy || "L2 Engineering");
    setIsRulesModalOpen(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setCreateGroupError("Group Name is mandatory. Please enter a group name.");
      return;
    }
    if (groups?.some(g => g.name?.trim().toLowerCase() === cleanName.toLowerCase())) {
      setCreateGroupError("An Assignment Group with this name already exists. Please use a different name.");
      return;
    }
    if (moduleType !== "problem" && !supportLevelId) {
      setCreateGroupError("Support Level is mandatory for incident assignment groups. Please select a support level.");
      return;
    }
    setCreateGroupError(null);
    createGroup.mutate(
      {
        name: cleanName,
        description,
        module_type: moduleType,
        support_level: moduleType === "problem" ? "Problem" : (supportLevel || "L1"),
        support_level_id: moduleType === "problem" ? undefined : (supportLevelId || undefined),
        assignment_method: assignmentMethod,
        is_active: isActive
      },
      {
        onSuccess: () => {
          setCreateGroupError(null);
          setIsCreateModalOpen(false);
        },
        onError: (err: any) => {
          setCreateGroupError(err?.response?.data?.detail || "Failed to create assignment group.");
        }
      }
    );
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetGroup = editingGroup || activeGroup || groups?.find(g => g.id === selectedGroupId);
    if (!targetGroup) return;

    setEditGroupError(null);
    const cleanName = name.trim();
    if (groups?.some(g => g.id !== targetGroup.id && g.name?.trim().toLowerCase() === cleanName.toLowerCase())) {
      setEditGroupError("An Assignment Group with this name already exists. Please use a different name.");
      return;
    }
    const origMod = (targetGroup.module_type || "incident").toLowerCase();
    const newMod = (moduleType || "incident").toLowerCase();

    if (origMod !== newMod) {
      try {
        setCheckingActiveWork(true);
        const { data } = await api.get(`/assignment-groups/${targetGroup.id}/active-work-count`);
        if (origMod === "incident" && newMod === "problem" && data.active_incidents > 0) {
          setEditGroupError(`Cannot change group type to Problem Management: '${targetGroup.name}' currently has ${data.active_incidents} active incident(s). Please resolve or reassign them before changing the group type.`);
          setCheckingActiveWork(false);
          return;
        }
        if (origMod === "problem" && newMod === "incident" && data.active_problems > 0) {
          setEditGroupError(`Cannot change group type to Incident Management: '${targetGroup.name}' currently has ${data.active_problems} active problem(s). Please resolve or reassign them before changing the group type.`);
          setCheckingActiveWork(false);
          return;
        }
      } catch (err: any) {
        console.error("Failed to check active work count", err);
      } finally {
        setCheckingActiveWork(false);
      }
    }

    updateGroup.mutate(
      {
        id: targetGroup.id,
        updates: {
          name,
          description,
          module_type: moduleType,
          support_level: moduleType === "problem" ? "Problem" : (supportLevel || "L1"),
          support_level_id: moduleType === "problem" ? undefined : (supportLevelId || undefined),
          assignment_method: assignmentMethod,
          is_active: isActive
        }
      },
      {
        onSuccess: () => {
          setEditGroupError(null);
          setIsEditModalOpen(false);
          setEditingGroup(null);
        },
        onError: (err: any) => {
          const detail = typeof err?.response?.data?.detail === "string"
            ? err.response.data.detail
            : (Array.isArray(err?.response?.data?.detail) ? err.response.data.detail[0]?.msg : err?.message) || "Failed to update assignment group.";
          setEditGroupError(detail);
        }
      }
    );
  };

  const handleSaveRulesSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;

    updateGroup.mutate(
      {
        id: activeGroup.id,
        updates: {
          assignment_method: assignmentMethod,
          max_active_tickets: Number(maxActiveTickets),
          escalation_policy: escalationPolicy
        }
      },
      { onSuccess: () => setIsRulesModalOpen(false) }
    );
  };

  const toggleGroupActiveStatus = (group: AssignmentGroup) => {
    updateGroup.mutate({
      id: group.id,
      updates: { is_active: !(group.is_active ?? true) }
    });
  };

  // Add Manager Modal Handlers
  const openAddManagerModal = () => {
    if (!activeGroup) return;
    const currentMgrIds = activeGroup.managers?.map(m => m.id) || [];
    setSelectedManagerIds(currentMgrIds);
    setManagerSearch("");
    setIsAddManagerModalOpen(true);
  };

  const handleSaveManagers = () => {
    if (!activeGroup) return;
    updateGroup.mutate(
      {
        id: activeGroup.id,
        updates: { manager_ids: selectedManagerIds }
      },
      { onSuccess: () => setIsAddManagerModalOpen(false) }
    );
  };

  const removeManager = (managerId: string) => {
    if (!activeGroup) return;
    const currentMgrIds = activeGroup.managers?.map(m => m.id) || [];
    const updatedMgrIds = currentMgrIds.filter(id => id !== managerId);
    updateGroup.mutate({
      id: activeGroup.id,
      updates: { manager_ids: updatedMgrIds }
    });
  };

  // Add Engineer Modal Handlers
  const openAddEngineerModal = () => {
    if (!activeGroup) return;
    const currentMemberIds = Array.from(new Set(activeGroup.members?.map(m => m.user_id) || []));
    setSelectedEngineerIds(currentMemberIds);
    setEngineerSearch("");
    setIsAddEngineerModalOpen(true);
  };

  const handleSaveEngineers = () => {
    if (!activeGroup) return;
    const uniqueIds = Array.from(new Set(selectedEngineerIds.filter(Boolean)));
    const member_assignments: MemberRoleAssignment[] = uniqueIds.map(user_id => ({
      user_id,
      member_role: "Engineer"
    }));

    updateGroup.mutate(
      {
        id: activeGroup.id,
        updates: { member_assignments }
      },
      {
        onSuccess: () => setIsAddEngineerModalOpen(false),
        onError: (err: any) => {
          const msg = err?.response?.data?.detail || err?.message || "Failed to update engineers.";
          alert(msg);
        }
      }
    );
  };

  const removeEngineer = (userId: string) => {
    if (!activeGroup) return;
    const uniqueIds = Array.from(new Set(
      uniqueMembers
        .filter(m => (m.user_id || m.user?.id) !== userId)
        .map(m => m.user_id || m.user?.id)
        .filter(Boolean)
    ));
    const currentMemberAssignments = uniqueIds.map(user_id => ({
      user_id,
      member_role: "Engineer"
    }));

    updateGroup.mutate({
      id: activeGroup.id,
      updates: { member_assignments: currentMemberAssignments }
    }, {
      onError: (err: any) => {
        const msg = err?.response?.data?.detail || err?.message || "Failed to remove engineer.";
        alert(msg);
      }
    });
  };

  const filteredManagerOptions = managersList.filter(m => {
    const q = managerSearch.trim().toLowerCase();
    if (!q) return true;
    return (m.full_name || "").toLowerCase().includes(q) ||
      (m.email || "").toLowerCase().includes(q) ||
      ((m as any).employee_id || "").toLowerCase().includes(q);
  });

  const filteredEngineerOptions = engineersList.filter(u => {
    const q = engineerSearch.trim().toLowerCase();
    if (!q) return true;
    return (u.full_name || "").toLowerCase().includes(q) ||
      (u.email || "").toLowerCase().includes(q) ||
      ((u as any).employee_id || "").toLowerCase().includes(q);
  });

  const uniqueManagers = React.useMemo(() => {
    if (!activeGroup?.managers) return [];
    const seen = new Set<string>();
    return activeGroup.managers.filter((mgr: any) => {
      if (!mgr.id || seen.has(mgr.id)) return false;
      seen.add(mgr.id);
      return true;
    });
  }, [activeGroup?.managers]);

  const uniqueMembers = React.useMemo(() => {
    if (!activeGroup?.members) return [];
    const mgrIds = new Set((activeGroup.managers || []).map((m: any) => m.id));
    const seen = new Set<string>();
    return activeGroup.members.filter((mem: any) => {
      const uid = mem.user_id || mem.user?.id || mem.id;
      if (!uid || seen.has(uid) || mgrIds.has(uid)) return false;
      seen.add(uid);
      return true;
    });
  }, [activeGroup?.members, activeGroup?.managers]);

  const assignedEngineersCount = uniqueMembers.length;
  const unassignedCount = unassignedTickets.length;

  // Managers & Agents Pagination & Search in Hierarchy & Roster
  const [managerPage, setManagerPage] = useState(1);
  const [agentPage, setAgentPage] = useState(1);
  const [managerSearchTerm, setManagerSearchTerm] = useState("");
  const [agentSearchTerm, setAgentSearchTerm] = useState("");
  const ROSTER_PAGE_SIZE = 5;

  React.useEffect(() => {
    setManagerPage(1);
    setAgentPage(1);
    setManagerSearchTerm("");
    setAgentSearchTerm("");
  }, [selectedGroupId]);

  const filteredManagers = React.useMemo(() => {
    if (!managerSearchTerm.trim()) return uniqueManagers;
    const term = managerSearchTerm.trim().toLowerCase();
    return uniqueManagers.filter((m: any) =>
      (m.full_name || "").toLowerCase().includes(term) ||
      (m.email || "").toLowerCase().includes(term) ||
      ((m as any).employee_id || "").toLowerCase().includes(term)
    );
  }, [uniqueManagers, managerSearchTerm]);

  const totalManagerPages = Math.max(1, Math.ceil(filteredManagers.length / ROSTER_PAGE_SIZE));

  React.useEffect(() => {
    if (managerPage > totalManagerPages) {
      setManagerPage(Math.max(1, totalManagerPages));
    }
  }, [managerPage, totalManagerPages]);

  const displayedManagers = React.useMemo(() => {
    const start = (managerPage - 1) * ROSTER_PAGE_SIZE;
    return filteredManagers.slice(start, start + ROSTER_PAGE_SIZE);
  }, [filteredManagers, managerPage]);

  const filteredAgents = React.useMemo(() => {
    if (!agentSearchTerm.trim()) return uniqueMembers;
    const term = agentSearchTerm.trim().toLowerCase();
    return uniqueMembers.filter((mem: any) => {
      const u = mem.user;
      const name = (u?.full_name || "").toLowerCase();
      const email = (u?.email || "").toLowerCase();
      const empId = ((u as any)?.employee_id || "").toLowerCase();
      return name.includes(term) || email.includes(term) || empId.includes(term);
    });
  }, [uniqueMembers, agentSearchTerm]);

  const totalAgentPages = Math.max(1, Math.ceil(filteredAgents.length / ROSTER_PAGE_SIZE));

  React.useEffect(() => {
    if (agentPage > totalAgentPages) {
      setAgentPage(Math.max(1, totalAgentPages));
    }
  }, [agentPage, totalAgentPages]);

  const displayedAgents = React.useMemo(() => {
    const start = (agentPage - 1) * ROSTER_PAGE_SIZE;
    return filteredAgents.slice(start, start + ROSTER_PAGE_SIZE);
  }, [filteredAgents, agentPage]);

  const getVisiblePages = (curr: number, total: number) => {
    if (total <= 5) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages: (number | string)[] = [];
    pages.push(1);
    if (curr > 3) pages.push("...");
    const start = Math.max(2, curr - 1);
    const end = Math.min(total - 1, curr + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (curr < total - 2) pages.push("...");
    pages.push(total);
    return pages;
  };

  return (
    <div className="space-y-6 w-full pb-16">
      {/* 1. Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            Assignment Group Administration
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1">
            Configure support groups, team hierarchy, queue rules, auto transfer timeouts, and view operational health.
          </p>
        </div>
      </div>

      {/* 1st: Main Navigation Tabs Bar (Support Levels, Assignment Groups, Assignment Routing Rules) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setMainTab("support_levels")}
            className={`px-3.5 py-2 rounded-lg text-[13px] font-bold transition cursor-pointer flex items-center gap-2 ${mainTab === "support_levels"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"
              }`}
          >
            <Layers className="h-4 w-4" /> Support Levels ({supportLevels?.length || 0})
          </button>
          <button
            onClick={() => setMainTab("groups")}
            className={`px-3.5 py-2 rounded-lg text-[13px] font-bold transition cursor-pointer flex items-center gap-2 ${mainTab === "groups"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"
              }`}
          >
            <Building2 className="h-4 w-4" /> Assignment Groups ({groups?.length || 0})
          </button>
          <button
            onClick={() => setMainTab("routing_rules")}
            className={`px-3.5 py-2 rounded-lg text-[13px] font-bold transition cursor-pointer flex items-center gap-2 ${mainTab === "routing_rules"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"
              }`}
          >
            <GitFork className="h-4 w-4" /> Assignment Routing Rules
          </button>
        </div>
      </div>

      {mainTab === "support_levels" ? (
        <SupportLevelsTab />
      ) : mainTab === "routing_rules" ? (
        <RoutingRulesTab />
      ) : (
        <div className="flex flex-col lg:flex-row gap-6 items-stretch">
          {/* LEFT PANEL: TABLE VIEW */}
          <div className={`w-full flex flex-col gap-4 ${activeGroup ? "lg:w-5/12 xl:w-1/3" : ""}`}>

            {/* Module Type Filter Pills (Problem Groups hidden) */}
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
              <button
                type="button"
                onClick={() => { setModuleFilter("all"); setGroupPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-[13px] font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  moduleFilter === "all" ? "bg-[#1B45A8] text-white shadow-2xs" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                All Groups
                <span className={`text-[11px] px-1.5 py-0.2 rounded-lg ${moduleFilter === "all" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-700"}`}>
                  {groups?.filter(g => (g.module_type || "incident") !== "problem").length || 0}
                </span>
              </button>
            </div>

            {/* Search Bar & Header Toolbar */}
            <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={groupSearch}
                  onChange={(e) => setGroupSearch(e.target.value)}
                  placeholder="Search groups by name, ID, manager, employee, email..."
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-8 py-1.5 text-[12.5px] font-semibold text-slate-900 focus:border-[#1B45A8]"
                />
                {groupSearch && (
                  <button
                    type="button"
                    onClick={() => setGroupSearch("")}
                    className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => { setStatusFilter(e.target.value as any); setGroupPage(1); }}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[12px] font-bold text-slate-700 bg-white cursor-pointer"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active Only</option>
                  <option value="inactive">Inactive Only</option>
                </select>

                <select
                  value={managerFilter}
                  onChange={(e) => { setManagerFilter(e.target.value); setGroupPage(1); }}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[12px] font-bold text-slate-700 bg-white cursor-pointer max-w-[150px] truncate"
                >
                  <option value="all">All Managers</option>
                  {allGroupManagers.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>

                {!activeGroup && (
                  <button
                    onClick={openCreateModal}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-3 py-1.5 text-[12px] font-bold text-white shadow-2xs transition shrink-0 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> + Create Group
                  </button>
                )}
              </div>
            </div>

            {/* Table */}
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden flex-1 flex flex-col justify-between">
              <div className="overflow-x-auto flex-1">
                <table className="min-w-full divide-y divide-slate-200 text-[13px]">
                  <thead className="bg-[#F8FAFC]">
                    <tr>
                      <th
                        className="px-4 py-3 text-left font-bold text-slate-600 uppercase tracking-wider cursor-pointer hover:bg-slate-100 transition"
                        onClick={() => setGroupSort({ field: "name", order: groupSort.field === "name" && groupSort.order === "asc" ? "desc" : "asc" })}
                      >
                        Group Name
                      </th>
                      {!activeGroup && (
                        <>
                          <th className="px-4 py-3 text-left font-bold text-slate-600 uppercase tracking-wider">
                            Module Type
                          </th>
                          <th className="px-4 py-3 text-left font-bold text-slate-600 uppercase tracking-wider">
                            Group Manager
                          </th>
                          <th
                            className="px-4 py-3 text-left font-bold text-slate-600 uppercase tracking-wider cursor-pointer hover:bg-slate-100 transition"
                            onClick={() => setGroupSort({ field: "member_count", order: groupSort.field === "member_count" && groupSort.order === "asc" ? "desc" : "asc" })}
                          >
                            Total Members
                          </th>
                          <th className="px-4 py-3 text-left font-bold text-slate-600 uppercase tracking-wider">
                            Status
                          </th>
                          <th className="px-4 py-3 text-left font-bold text-slate-600 uppercase tracking-wider">
                            Created Date
                          </th>
                        </>
                      )}
                      <th className="px-4 py-3 text-center font-bold text-slate-600 uppercase tracking-wider w-24">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {isLoading ? (
                      <tr><td colSpan={activeGroup ? 2 : 7} className="p-6 text-center text-slate-400">Loading groups...</td></tr>
                    ) : paginatedGroups.length === 0 ? (
                      <tr><td colSpan={activeGroup ? 2 : 7} className="p-6 text-center text-slate-400">No assignment groups match the selected filters.</td></tr>
                    ) : (
                      paginatedGroups.map((g) => {
                        const isSelected = activeGroup?.id === g.id;
                        const totalMembers = getUniqueMemberCount(g);
                        const mgrText = (g.managers && g.managers.length > 0)
                          ? g.managers.map(m => m.full_name || m.email).join(", ")
                          : null;
                        const modType = (g.module_type || "incident").toLowerCase();

                        return (
                          <tr
                            key={g.id}
                            onClick={() => setSelectedGroupId(g.id)}
                            className={`cursor-pointer transition hover:bg-blue-50/50 ${isSelected ? "bg-[#173F8A]/5 border-l-4 border-l-[#173F8A]" : "border-l-4 border-l-transparent"}`}
                          >
                            <td className="px-4 py-3 max-w-[260px]">
                              <div className="font-extrabold text-[#173F8A] truncate" title={g.name}>{g.name}</div>
                              {g.description && (
                                <div className="text-[11px] text-slate-400 truncate max-w-[220px]">{g.description}</div>
                              )}
                              {activeGroup && (
                                <div className="text-[11px] text-slate-500 font-medium mt-1 flex items-center gap-1.5">
                                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                    modType === "problem"
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-sky-100 text-sky-800"
                                  }`}>
                                    {modType === "problem" ? "Problem" : "Incident"}
                                  </span>
                                  <span>&bull; {totalMembers} Members</span>
                                </div>
                              )}
                              {!(g.is_active ?? true) && (
                                <span className="text-[10px] text-red-500 font-bold"> (Inactive)</span>
                              )}
                            </td>
                            {!activeGroup && (
                              <>
                                <td className="px-4 py-3">
                                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
                                    modType === "problem"
                                      ? "bg-blue-50 text-blue-700 border-blue-200"
                                      : "bg-sky-50 text-sky-700 border-sky-200"
                                  }`}>
                                    {modType === "problem" ? "Problem" : "Incident"}
                                  </span>
                                </td>
                                <td className="px-4 py-3 font-medium text-slate-700">
                                  {mgrText ? (
                                    <span className="truncate max-w-[150px] inline-block font-semibold" title={mgrText}>
                                      {mgrText}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400 italic text-[12px]">None Assigned</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 font-semibold text-slate-600">
                                  <span className="bg-slate-100 px-2 py-0.5 rounded-md text-[12px] font-bold text-slate-700">
                                    {totalMembers} users
                                  </span>
                                </td>
                                <td className="px-4 py-3">
                                  {(g.is_active ?? true) ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      Active
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-bold bg-red-50 text-red-600 border border-red-200">
                                      Inactive
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-[11.5px] text-slate-500 font-mono">
                                  {g.created_at ? formatIST(g.created_at).split(",")[0] : "-"}
                                </td>
                              </>
                            )}
                            <td className="px-4 py-3 text-center whitespace-nowrap align-middle" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => openEditModalForGroup(g, e)}
                                  title="Edit group"
                                  aria-label="Edit group"
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-[#1B45A8] hover:bg-blue-50 transition cursor-pointer"
                                >
                                  <Edit3 className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteGroup(g, e)}
                                  title="Delete group"
                                  aria-label="Delete group"
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              
              {/* Pagination */}
              <PaginationControl
                currentPage={groupPage}
                totalPages={totalGroupPages}
                totalCount={sortedGroups.length}
                pageSize={groupPageSize}
                onPageChange={setGroupPage}
                onPageSizeChange={(newSize) => {
                  setGroupPageSize(newSize);
                  setGroupPage(1);
                }}
                itemLabel="records"
              />
            </div>
          </div>

          {/* RIGHT PANEL: DETAILS */}
          {activeGroup && (
            <div className="w-full lg:w-7/12 xl:w-2/3 flex flex-col gap-4">
              
              {/* Details Header Card */}
              <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-1 bg-[#173F8A]"></div>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <h2 className="text-[20px] font-extrabold text-[#173F8A]">{activeGroup.name}</h2>
                      {!(activeGroup.is_active ?? true) && (
                        <span className="bg-red-50 text-red-600 text-[11px] font-bold px-2 py-0.5 rounded border border-red-200">Inactive</span>
                      )}
                    </div>
                    <p className="text-[13px] text-slate-500 max-w-xl">{activeGroup.description || "No description provided."}</p>
                    <div className="flex items-center gap-3 mt-3 text-[12px] font-semibold">
                      <span className="flex items-center gap-1.5 text-slate-600 bg-slate-100 px-2.5 py-1 rounded-md">
                        <Layers className="h-3.5 w-3.5 text-slate-400" /> {activeGroup.support_level}
                      </span>
                      <span className="flex items-center gap-1.5 text-slate-600 bg-slate-100 px-2.5 py-1 rounded-md">
                        <Building2 className="h-3.5 w-3.5 text-slate-400" /> {activeGroup.owner_type === "CUSTOMER" ? "Customer Scoped" : "MSP Scoped"}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      onClick={() => setSelectedGroupId(null)}
                      className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Tabs Bar */}
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
                <button
                  onClick={() => setActiveTab("roster")}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-bold transition ${activeTab === "roster"
                    ? "text-[#173F8A] bg-blue-50/80 border border-blue-200"
                    : "text-slate-500 hover:text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <UsersIcon className="h-4 w-4" /> Team Members & Hierarchy
                </button>
                <button
                  onClick={() => setActiveTab("rules")}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-bold transition ${activeTab === "rules"
                    ? "text-[#173F8A] bg-blue-50/80 border border-blue-200"
                    : "text-slate-500 hover:text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" /> Queue & Auto Transfer Rules
                </button>
              </div>

              {/* Tab Contents */}
              {activeTab === "roster" && (
                <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-sm flex-1 flex flex-col">
                  <div className="flex items-center justify-between mb-4 shrink-0">
                    <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                      <GitFork className="h-4 w-4 text-[#173F8A]" /> Hierarchy & Roster
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={openAddManagerModal}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#F8FAFC] border border-slate-200 px-3 py-1.5 text-[12px] font-bold text-[#173F8A] hover:bg-slate-100 transition"
                      >
                        <UserPlus className="h-3.5 w-3.5" /> Add Manager
                      </button>
                      <button
                        onClick={openAddEngineerModal}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#173F8A] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-brand-800 transition shadow-sm"
                      >
                        <UserPlus className="h-3.5 w-3.5" /> Add Agent
                      </button>
                    </div>
                  </div>

                  {!uniqueManagers.length && !uniqueMembers.length ? (
                    <div className="flex-1 rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-10 text-center flex flex-col items-center justify-center">
                      <UsersIcon className="h-10 w-10 text-slate-300 mb-3" />
                      <h4 className="font-bold text-slate-700 text-[14px]">No Members Found</h4>
                      <p className="text-[12px] text-slate-500 max-w-sm mt-1">Assign managers or agents to this group to begin routing incidents to them.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 items-stretch">
                      {/* Managers */}
                      <div className="rounded-lg border border-slate-200/80 bg-slate-50/40 p-3.5 space-y-3 flex flex-col justify-between min-w-0">
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-[12px] font-extrabold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                              Group Managers ({uniqueManagers.length})
                            </h4>
                            {filteredManagers.length > ROSTER_PAGE_SIZE && (
                              <span className="text-[11px] font-semibold text-slate-400">
                                Page {managerPage} of {totalManagerPages}
                              </span>
                            )}
                          </div>

                          {/* Search bar when managers count > page size */}
                          {uniqueManagers.length > ROSTER_PAGE_SIZE && (
                            <div className="relative">
                              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                              <input
                                type="text"
                                placeholder="Search managers..."
                                value={managerSearchTerm}
                                onChange={(e) => {
                                  setManagerSearchTerm(e.target.value);
                                  setManagerPage(1);
                                }}
                                className="w-full pl-8 pr-7 py-1 text-[12px] rounded-md border border-slate-200 bg-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#173F8A] focus:border-[#173F8A]"
                              />
                              {managerSearchTerm && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManagerSearchTerm("");
                                    setManagerPage(1);
                                  }}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )}

                          <div className="space-y-2">
                            {displayedManagers.length === 0 && (
                              <p className="text-[12px] text-slate-400 italic py-2">
                                {uniqueManagers.length === 0 ? "No managers assigned." : "No managers match search."}
                              </p>
                            )}
                            {displayedManagers.map((mgr) => (
                              <div key={mgr.id} className="p-2.5 rounded-lg border border-slate-200/80 bg-white flex items-center justify-between gap-2 hover:border-slate-300 transition min-w-0">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="h-7 w-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-[11px] shrink-0">
                                    {(mgr.full_name || mgr.email)[0].toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-bold text-[12.5px] text-slate-900 truncate" title={mgr.full_name || mgr.email}>{mgr.full_name || mgr.email}</p>
                                    <p className="text-[11px] text-slate-500 font-mono truncate" title={mgr.email}>{mgr.email}</p>
                                  </div>
                                </div>
                                <button onClick={() => removeManager(mgr.id)} className="p-1 text-slate-400 hover:text-red-500 transition rounded-md hover:bg-slate-50 shrink-0" title="Remove manager">
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Managers Pagination Bar if > page size */}
                        {filteredManagers.length > ROSTER_PAGE_SIZE && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/80 text-[11.5px] text-slate-600 font-medium mt-2">
                            <span>
                              Showing <strong>{(managerPage - 1) * ROSTER_PAGE_SIZE + 1}–{Math.min(managerPage * ROSTER_PAGE_SIZE, filteredManagers.length)}</strong> of <strong>{filteredManagers.length}</strong>
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setManagerPage((p) => Math.max(1, p - 1))}
                                disabled={managerPage === 1}
                                className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition"
                                title="Previous page"
                              >
                                <ChevronLeft className="h-3.5 w-3.5" />
                              </button>
                              {getVisiblePages(managerPage, totalManagerPages).map((p, idx) =>
                                typeof p === "number" ? (
                                  <button
                                    key={p}
                                    type="button"
                                    onClick={() => setManagerPage(p)}
                                    className={`min-w-[26px] h-6 px-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                                      managerPage === p
                                        ? "bg-[#173F8A] text-white shadow-2xs"
                                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                                    }`}
                                  >
                                    {p}
                                  </button>
                                ) : (
                                  <span key={`mgr-ellipsis-${idx}`} className="px-0.5 text-slate-400 font-bold text-[11px]">
                                    ...
                                  </span>
                                )
                              )}
                              <button
                                type="button"
                                onClick={() => setManagerPage((p) => Math.min(totalManagerPages, p + 1))}
                                disabled={managerPage === totalManagerPages}
                                className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition"
                                title="Next page"
                              >
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Agents */}
                      <div className="rounded-lg border border-slate-200/80 bg-slate-50/40 p-3.5 space-y-3 flex flex-col justify-between min-w-0">
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-[12px] font-extrabold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                              Group Agents ({uniqueMembers.length})
                            </h4>
                            {filteredAgents.length > ROSTER_PAGE_SIZE && (
                              <span className="text-[11px] font-semibold text-slate-400">
                                Page {agentPage} of {totalAgentPages}
                              </span>
                            )}
                          </div>

                          {/* Search bar when agents count > page size */}
                          {uniqueMembers.length > ROSTER_PAGE_SIZE && (
                            <div className="relative">
                              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                              <input
                                type="text"
                                placeholder="Search agents..."
                                value={agentSearchTerm}
                                onChange={(e) => {
                                  setAgentSearchTerm(e.target.value);
                                  setAgentPage(1);
                                }}
                                className="w-full pl-8 pr-7 py-1 text-[12px] rounded-md border border-slate-200 bg-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#173F8A] focus:border-[#173F8A]"
                              />
                              {agentSearchTerm && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAgentSearchTerm("");
                                    setAgentPage(1);
                                  }}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )}

                          <div className="space-y-2">
                            {displayedAgents.length === 0 && (
                              <p className="text-[12px] text-slate-400 italic py-2">
                                {uniqueMembers.length === 0 ? "No agents assigned." : "No agents match search."}
                              </p>
                            )}
                            {displayedAgents.map((mem) => {
                              const u = mem.user;
                              const userName = u?.full_name || u?.email || "Agent";
                              return (
                                <div key={mem.id || mem.user_id} className="p-2.5 rounded-lg border border-slate-200/80 bg-white flex items-center justify-between gap-2 hover:border-slate-300 transition min-w-0">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="h-7 w-7 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-[11px] shrink-0">
                                      {userName[0].toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-bold text-[12.5px] text-slate-900 truncate" title={userName}>{userName}</p>
                                      <p className="text-[11px] text-slate-500 font-mono truncate" title={u?.email}>{u?.email}</p>
                                    </div>
                                  </div>
                                  <button onClick={() => removeEngineer(mem.user_id)} className="p-1 text-slate-400 hover:text-red-500 transition rounded-md hover:bg-slate-50 shrink-0" title="Remove agent">
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Agents Pagination Bar if > page size */}
                        {filteredAgents.length > ROSTER_PAGE_SIZE && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/80 text-[11.5px] text-slate-600 font-medium mt-2">
                            <span>
                              Showing <strong>{(agentPage - 1) * ROSTER_PAGE_SIZE + 1}–{Math.min(agentPage * ROSTER_PAGE_SIZE, filteredAgents.length)}</strong> of <strong>{filteredAgents.length}</strong>
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setAgentPage((p) => Math.max(1, p - 1))}
                                disabled={agentPage === 1}
                                className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition"
                                title="Previous page"
                              >
                                <ChevronLeft className="h-3.5 w-3.5" />
                              </button>
                              {getVisiblePages(agentPage, totalAgentPages).map((p, idx) =>
                                typeof p === "number" ? (
                                  <button
                                    key={p}
                                    type="button"
                                    onClick={() => setAgentPage(p)}
                                    className={`min-w-[26px] h-6 px-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                                      agentPage === p
                                        ? "bg-[#173F8A] text-white shadow-2xs"
                                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                                    }`}
                                  >
                                    {p}
                                  </button>
                                ) : (
                                  <span key={`agt-ellipsis-${idx}`} className="px-0.5 text-slate-400 font-bold text-[11px]">
                                    ...
                                  </span>
                                )
                              )}
                              <button
                                type="button"
                                onClick={() => setAgentPage((p) => Math.min(totalAgentPages, p + 1))}
                                disabled={agentPage === totalAgentPages}
                                className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition"
                                title="Next page"
                              >
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab: Rules */}
              {activeTab === "rules" && (
                <div className="bg-white rounded-lg border border-slate-200 p-6 shadow-sm space-y-6 flex-1 flex flex-col">
                  
                  {/* Assignment Settings Header */}
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="font-extrabold text-slate-900 text-[15px]">Assignment & Workload Rules</h3>
                      <p className="text-[12px] text-slate-500 mt-1">Configure auto-assignment mode and load limits.</p>
                    </div>
                    <button onClick={openRulesModal} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 px-3 py-1.5 text-[12px] font-bold text-slate-700 transition">
                      <Edit3 className="h-3.5 w-3.5" /> Edit Rules
                    </button>
                  </div>

                  {/* Settings Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-[#F8FAFC] p-4 rounded-lg border border-slate-100">
                      <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-widest block mb-1">Assignment Method</span>
                      <p className="text-[14px] font-extrabold text-[#173F8A]">{activeGroup.assignment_method || "Manual Claim"}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {activeGroup.assignment_method === "Round Robin" ? "Evenly rotates among available engineers." : activeGroup.assignment_method === "Least Loaded" ? "Assigns to engineer with lowest active incident count." : "Incidents remain unassigned for manual claiming."}
                      </p>
                    </div>
                    <div className="bg-[#F8FAFC] p-4 rounded-lg border border-slate-100">
                      <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-widest block mb-1">Workload Limit</span>
                      <p className="text-[14px] font-extrabold text-slate-800">{activeGroup.max_active_tickets ?? 50} Active Incidents / Tech</p>
                      <p className="text-[11px] text-slate-500 mt-1">Engineers at capacity will not receive auto-assignments.</p>
                    </div>
                  </div>

                  {/* Auto Transfer Rules Header */}
                  <div className="pt-4 border-t border-slate-100">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-[#1B45A8]" /> Auto Transfer Triggers ({escalationRules?.length || 0})
                        </h3>
                      </div>
                      <button onClick={() => openEscalationRuleModal()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-[12px] font-bold text-slate-700 shadow-sm transition">
                        <Plus className="h-3.5 w-3.5" /> Add Trigger
                      </button>
                    </div>

                    <div className="overflow-hidden rounded-lg border border-slate-200">
                      <table className="min-w-full divide-y divide-slate-200 text-[12px]">
                        <thead className="bg-slate-50 font-bold text-slate-500 uppercase tracking-wider">
                          <tr>
                            <th className="px-4 py-2.5 text-left">Rule Name</th>
                            <th className="px-4 py-2.5 text-left">Condition</th>
                            <th className="px-4 py-2.5 text-left">Next Target</th>
                            <th className="px-4 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {!escalationRules || escalationRules.length === 0 ? (
                            <tr><td colSpan={4} className="p-6 text-center text-slate-400">No auto transfer rules configured.</td></tr>
                          ) : (
                            escalationRules.map((rule) => (
                              <tr key={rule.id} className="hover:bg-slate-50 transition">
                                <td className="px-4 py-3">
                                  <div className="font-bold text-slate-800">{rule.name}</div>
                                  <div className="text-[10px] text-slate-500">{rule.priority} &bull; {rule.category || "*"}</div>
                                </td>
                                <td className="px-4 py-3">
                                  <span className="bg-[#EEF6FD] text-[#1B45A8] px-2 py-0.5 rounded font-mono text-[10px] font-semibold border border-[#CFE3F6]">
                                    {rule.trigger_type === "unassigned_time"
                                      ? `${rule.trigger_value}m Unassigned`
                                      : rule.trigger_type === "inactivity_time"
                                        ? `${rule.trigger_value}m Inactive`
                                        : `${rule.trigger_value}% to Breach`}
                                  </span>
                                </td>
                                <td className="px-4 py-3 font-semibold text-blue-600">{rule.target_group_name || "Same Group"}</td>
                                <td className="px-4 py-3 text-right space-x-2">
                                  <button onClick={() => openEscalationRuleModal(rule)} className="text-slate-400 hover:text-[#173F8A] font-bold">Edit</button>
                                  <button onClick={() => { if (confirm(`Delete rule '${rule.name}'?`)) deleteEscalationRule.mutate(rule.id); }} className="text-slate-400 hover:text-red-500 font-bold">Delete</button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MODALS */}

      {/* Modal A: Create Group Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-md w-full shadow-2xl overflow-hidden border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-[15px]">Create Assignment Group</h3>
              <button onClick={() => setIsCreateModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4 text-[13px]">
              {createGroupError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[12.5px] font-medium flex items-start gap-2.5 shadow-2xs">
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="flex-1 leading-snug">{createGroupError}</div>
                </div>
              )}
              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Group Name *</label>
                <input
                  type="text"
                  required
                  maxLength={50}
                  placeholder="e.g., L1 Desktop Support"
                  value={name}
                  onChange={(e) => setName(e.target.value.slice(0, 50))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-semibold focus:border-[#1B45A8]"
                />
              </div>

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Group Type *</label>
                <select
                  value={moduleType}
                  onChange={(e) => {
                    const newMod = e.target.value as any;
                    setModuleType(newMod);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] cursor-pointer bg-white"
                >
                  <option value="incident">Incident Management</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[13px] font-bold text-slate-700">Description</label>
                  <span className="text-[11px] font-semibold text-slate-400">{description.length}/200</span>
                </div>
                <textarea
                  rows={2}
                  maxLength={200}
                  placeholder="Group scope and responsibilities (max 200 chars)..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value.slice(0, 200))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] focus:border-[#1B45A8] break-words"
                />
              </div>

              {moduleType !== "problem" && (
                <div>
                  <label className="block text-[13px] font-bold text-slate-700 mb-1">Support Level *</label>
                  <select
                    required
                    value={supportLevelId}
                    onChange={(e) => {
                      const slId = e.target.value;
                      setSupportLevelId(slId);
                      const sl = supportLevels?.find(s => s.id === slId);
                      if (sl) setSupportLevel(sl.level_code);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] cursor-pointer bg-white"
                  >
                    <option value="">-- Select Support Level (Mandatory) --</option>
                    {supportLevels?.map((sl) => (
                      <option key={sl.id} value={sl.id}>
                        {sl.level_code} – {sl.level_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Assignment Routing Method</label>
                <select
                  value={assignmentMethod}
                  onChange={(e) => setAssignmentMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] cursor-pointer"
                >
                  <option value="Manual Claim">Manual Claim</option>
                  <option value="Round Robin">Round Robin</option>
                  <option value="Least Loaded">Least Loaded</option>
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  {assignmentMethod === "Round Robin" ? "Evenly rotates tickets among active engineers." : assignmentMethod === "Least Loaded" ? "Assigns to engineer with lowest active incident count." : "Incidents remain unassigned in queue for manual claiming."}
                </p>
              </div>

              <div className="pt-2">
                <label className="flex items-center gap-2 text-[13px] font-bold text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4"
                  />
                  Active Status
                </label>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#1B45A8] px-5 py-2 text-[13px] font-extrabold text-white hover:bg-[#153784] shadow-2xs cursor-pointer"
                >
                  Create Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal B: Edit Group Details Modal */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-md w-full shadow-2xl overflow-hidden border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-[15px]">Configure {(editingGroup || activeGroup)?.name}</h3>
              <button onClick={() => { setIsEditModalOpen(false); setEditingGroup(null); }} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-6 space-y-4 text-[13px]">
              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Group Name *</label>
                <input
                  type="text"
                  required
                  maxLength={50}
                  value={name}
                  onChange={(e) => setName(e.target.value.slice(0, 50))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-semibold focus:border-[#1B45A8]"
                />
              </div>

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Group Type *</label>
                <select
                  value={moduleType}
                  onChange={async (e) => {
                    const newMod = e.target.value as any;
                    setModuleType(newMod);
                    setEditGroupError(null);
                    const targetGroup = editingGroup || activeGroup || groups?.find(g => g.id === selectedGroupId);
                    const origMod = (targetGroup?.module_type || "incident").toLowerCase();
                    if (newMod === "incident" && (!supportLevelId || supportLevel === "Problem")) {
                      if (supportLevels && supportLevels.length > 0) {
                        setSupportLevelId(supportLevels[0].id);
                        setSupportLevel(supportLevels[0].level_code);
                      }
                    }
                    if (targetGroup && origMod !== newMod) {
                      try {
                        setCheckingActiveWork(true);
                        const { data } = await api.get(`/assignment-groups/${targetGroup.id}/active-work-count`);
                        if (origMod === "incident" && newMod === "problem" && data.active_incidents > 0) {
                          setEditGroupError(`Cannot change group type to Problem Management: '${targetGroup.name}' currently has ${data.active_incidents} active incident(s). Please resolve or reassign them before changing the group type.`);
                        } else if (origMod === "problem" && newMod === "incident" && data.active_problems > 0) {
                          setEditGroupError(`Cannot change group type to Incident Management: '${targetGroup.name}' currently has ${data.active_problems} active problem(s). Please resolve or reassign them before changing the group type.`);
                        }
                      } catch (err) {
                        console.error("Failed to check active work", err);
                      } finally {
                        setCheckingActiveWork(false);
                      }
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] cursor-pointer bg-white"
                >
                  <option value="incident">Incident Management</option>
                </select>
                {checkingActiveWork && (
                  <p className="text-[11px] text-blue-600 mt-1 font-medium">Checking active work for group...</p>
                )}
              </div>

              {editGroupError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[12.5px] font-medium flex items-start gap-2.5 shadow-2xs">
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="flex-1 leading-snug">{editGroupError}</div>
                </div>
              )}

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[13px] font-bold text-slate-700">Description</label>
                  <span className="text-[11px] font-semibold text-slate-400">{description.length}/200</span>
                </div>
                <textarea
                  rows={2}
                  maxLength={200}
                  value={description}
                  onChange={(e) => setDescription(e.target.value.slice(0, 200))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] focus:border-[#1B45A8] break-words"
                />
              </div>

              {moduleType !== "problem" && (
                <div>
                  <label className="block text-[13px] font-bold text-slate-700 mb-1">Support Level *</label>
                  {((editingGroup || activeGroup)?.module_type === "problem" || !supportLevelId || supportLevel === "Problem") ? (
                    <select
                      required
                      value={supportLevelId}
                      onChange={(e) => {
                        const slId = e.target.value;
                        setSupportLevelId(slId);
                        const sl = supportLevels?.find(s => s.id === slId);
                        if (sl) setSupportLevel(sl.level_code);
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] cursor-pointer bg-white"
                    >
                      <option value="">-- Select Support Level (Mandatory) --</option>
                      {supportLevels?.map((sl) => (
                        <option key={sl.id} value={sl.id}>
                          {sl.level_code} – {sl.level_name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full rounded-lg border border-slate-200 bg-slate-100/70 px-3.5 py-2 text-[13px] font-bold text-slate-600 flex items-center justify-between cursor-not-allowed select-none">
                      <span>
                        {(() => {
                          const matched = supportLevels?.find(s => s.id === supportLevelId || s.level_code === supportLevel);
                          return matched ? `${matched.level_code} – ${matched.level_name}` : (supportLevel || "L1");
                        })()}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400 bg-slate-200/80 px-2 py-0.5 rounded">Fixed</span>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Assignment Routing Method</label>
                <select
                  value={assignmentMethod}
                  onChange={(e) => setAssignmentMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] cursor-pointer"
                >
                  <option value="Manual Claim">Manual Claim</option>
                  <option value="Round Robin">Round Robin</option>
                  <option value="Least Loaded">Least Loaded</option>
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  {assignmentMethod === "Round Robin" ? "Evenly rotates tickets among active engineers." : assignmentMethod === "Least Loaded" ? "Assigns to engineer with lowest active incident count." : "Incidents remain unassigned in queue for manual claiming."}
                </p>
              </div>

              <div className="pt-2">
                <label className="flex items-center gap-2 text-[13px] font-bold text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4"
                  />
                  Active Status
                </label>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { setIsEditModalOpen(false); setEditingGroup(null); }}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateGroup.isPending || checkingActiveWork || Boolean(editGroupError)}
                  className="rounded-lg bg-[#1B45A8] px-5 py-2 text-[13px] font-extrabold text-white hover:bg-[#153784] shadow-2xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {updateGroup.isPending ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal C: Edit Rules & Escalation Modal */}
      {isRulesModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-md w-full shadow-2xl overflow-hidden border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-[15px]">Edit Rules for {activeGroup?.name}</h3>
              <button onClick={() => setIsRulesModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRulesSubmit} className="p-6 space-y-4 text-[13px]">
              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Assignment Routing Method</label>
                <select
                  value={assignmentMethod}
                  onChange={(e) => setAssignmentMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] cursor-pointer"
                >
                  <option value="Manual Claim">Manual Claim</option>
                  <option value="Round Robin">Round Robin</option>
                  <option value="Least Loaded">Least Loaded</option>
                </select>
              </div>

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Engineers Load Limit Threshold (Max Active Incidents / Tech) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={maxActiveTickets}
                  onChange={(e) => setMaxActiveTickets(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-semibold focus:border-[#1B45A8]"
                />
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRulesModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#1B45A8] px-5 py-2 text-[13px] font-extrabold text-white hover:bg-[#153784] shadow-2xs cursor-pointer"
                >
                  Save Rules
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal D: Add Manager Multi-Select Modal */}
      {isAddManagerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-md w-full shadow-2xl overflow-hidden border border-slate-200 flex flex-col max-h-[80vh]">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-[15px]">
                Assign Managers to {activeGroup?.name}
              </h3>
              <button onClick={() => setIsAddManagerModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-3 overflow-y-auto flex-1 text-[13px]">
              <div className="relative">
                <Search className="h-3.5 w-3.5 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder={`Search ${activeGroup?.module_type === "problem" ? "problem managers" : "managers"} by name or email...`}
                  value={managerSearch}
                  onChange={(e) => setManagerSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 text-[13px] focus:border-[#1B45A8]"
                />
              </div>

              <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
                {filteredManagerOptions.length === 0 ? (
                  <p className="p-4 text-center text-[13px] text-slate-400">
                    No matching {activeGroup?.module_type === "problem" ? "Problem Managers" : "Incident Managers"} found for this organization.
                  </p>
                ) : (
                  filteredManagerOptions.map((m) => {
                    const isChecked = selectedManagerIds.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition select-none ${isChecked ? "bg-blue-50/80 border border-blue-200" : "bg-white border border-slate-100 hover:bg-slate-100/60"
                          }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              setSelectedManagerIds(prev =>
                                prev.includes(m.id) ? prev.filter(id => id !== m.id) : [...prev, m.id]
                              );
                            }}
                            className="rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] h-4 w-4"
                          />
                          <div>
                            <span className="font-bold text-slate-900 block text-[13px]">{m.full_name || m.email}</span>
                            <span className="text-[11px] text-slate-500 font-mono">{m.email}</span>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-slate-500 uppercase px-2 py-0.5 bg-slate-100 rounded">
                          {m.role}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50/50">
              <button
                type="button"
                onClick={() => setIsAddManagerModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveManagers}
                className="rounded-lg bg-[#1B45A8] px-5 py-2 text-[13px] font-extrabold text-white hover:bg-[#153784] shadow-2xs cursor-pointer"
              >
                Save Managers ({selectedManagerIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal E: Add Engineer Multi-Select Modal */}
      {isAddEngineerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-md w-full shadow-2xl overflow-hidden border border-slate-200 flex flex-col max-h-[80vh]">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-[15px]">
                Assign Agents to {activeGroup?.name}
              </h3>
              <button onClick={() => setIsAddEngineerModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-3 overflow-y-auto flex-1 text-[13px]">
              <div className="relative">
                <Search className="h-3.5 w-3.5 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder={`Search ${activeGroup?.module_type === "problem" ? "problem agents" : "agents"} by name or email...`}
                  value={engineerSearch}
                  onChange={(e) => setEngineerSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 text-[13px] focus:border-[#1B45A8]"
                />
              </div>

              <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
                {filteredEngineerOptions.length === 0 ? (
                  <p className="p-4 text-center text-[13px] text-slate-400">
                    No matching {activeGroup?.module_type === "problem" ? "Problem Agents" : "Incident Agents"} found for this organization.
                  </p>
                ) : (
                  filteredEngineerOptions.map((u) => {
                    const isChecked = selectedEngineerIds.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition select-none ${isChecked ? "bg-blue-50/80 border border-blue-200" : "bg-white border border-slate-100 hover:bg-slate-100/60"
                          }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              setSelectedEngineerIds(prev =>
                                prev.includes(u.id) ? prev.filter(id => id !== u.id) : [...prev, u.id]
                              );
                            }}
                            className="rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] h-4 w-4"
                          />
                          <div>
                            <span className="font-bold text-slate-900 block text-[13px]">{u.full_name || u.email}</span>
                            <span className="text-[11px] text-slate-500 font-mono">{u.role} &bull; {u.email}</span>
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50/50">
              <button
                type="button"
                onClick={() => setIsAddEngineerModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEngineers}
                className="rounded-lg bg-[#1B45A8] px-5 py-2 text-[13px] font-extrabold text-white hover:bg-[#153784] shadow-2xs cursor-pointer"
              >
                Save Agents ({selectedEngineerIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create/Edit Escalation Rule */}
      {isEscalationRuleModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between shrink-0">
              <h3 className="font-extrabold text-slate-900 text-[15px]">
                {editingEscalationRule ? "Edit Auto Transfer Rule" : "Create Auto Transfer Rule"}
              </h3>
              <button onClick={() => setIsEscalationRuleModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEscalationRuleSubmit} className="p-6 space-y-4 text-[13px] overflow-y-auto flex-1">
              {escalationRuleError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[12.5px] font-medium flex items-start gap-2.5 shadow-2xs">
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="flex-1 leading-snug">{escalationRuleError}</div>
                </div>
              )}
              <div className="bg-[#EEF6FD] border border-[#CFE3F6] rounded-lg p-3 flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#1B45A8]">Source Assignment Group:</span>
                <span className="text-[13px] font-bold text-[#1B45A8] bg-white px-2.5 py-0.5 rounded-lg border border-[#CFE3F6] shadow-2xs">
                  {activeGroup?.name || "Selected Group"}
                </span>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Rule Name *</label>
                <input
                  type="text"
                  required
                  maxLength={50}
                  placeholder="e.g., 30m Unassigned Auto-Transfer to L2"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value.slice(0, 50))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-semibold focus:border-[#1B45A8]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Trigger Condition *</label>
                  <select
                    required
                    value={ruleTriggerType}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setRuleTriggerType(nextType);
                      if (nextType === "time_before_breach" && Number(ruleTriggerVal) > 100) {
                        setRuleTriggerVal("");
                      }
                    }}
                    className={`w-full rounded-lg border px-3.5 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] cursor-pointer ${
                      !ruleTriggerType ? "border-amber-300 bg-amber-50/20" : "border-slate-300 bg-white"
                    }`}
                  >
                    <option value="" disabled>-- Select Trigger Condition --</option>
                    <option value="unassigned_time">Unassigned Time (Minutes)</option>
                    <option value="inactivity_time">Inactivity Time (Minutes)</option>
                    <option value="time_before_breach">Time Before Resolution Breach (% of SLA)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {ruleTriggerType === "time_before_breach"
                      ? "Trigger Value (% of SLA) *"
                      : "Trigger Value (Minutes) *"}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={ruleTriggerType === "time_before_breach" ? 100 : 99999}
                    placeholder={
                      ruleTriggerType === "time_before_breach"
                        ? "e.g. 20 (triggers when 20% SLA remains)"
                        : ruleTriggerType
                          ? "Enter minutes"
                          : "Select condition first"
                    }
                    disabled={!ruleTriggerType}
                    value={ruleTriggerVal}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRuleTriggerVal(val === "" ? "" : Number(val));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold focus:border-[#1B45A8] disabled:bg-slate-100 disabled:text-slate-400"
                  />
                  <p className="text-[11px] text-slate-400 font-medium mt-1">
                    {ruleTriggerType === "time_before_breach"
                      ? "Triggers auto transfer when remaining time before Resolution SLA breach reaches this percentage."
                      : ruleTriggerType === "inactivity_time"
                        ? "Triggers auto transfer when an incident in this group has no activity for this duration."
                        : ruleTriggerType === "unassigned_time"
                          ? "Triggers auto transfer when an incident in this group remains unassigned for this duration."
                          : "Select a condition above to configure the trigger threshold."}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Priority Filter *</label>
                  <select
                    required
                    value={rulePriority}
                    onChange={(e) => setRulePriority(e.target.value)}
                    className={`w-full rounded-lg border px-3.5 py-2 text-[13px] font-semibold text-slate-900 focus:border-[#1B45A8] cursor-pointer ${
                      !rulePriority ? "border-amber-300 bg-amber-50/20" : "border-slate-300 bg-white"
                    }`}
                  >
                    <option value="" disabled>-- Select Priority Scope --</option>
                    <option value="All">All Priorities</option>
                    <option value="P1 - Critical">P1 - Critical</option>
                    <option value="P2 - High">P2 - High</option>
                    <option value="P3 - Moderate">P3 - Moderate</option>
                    <option value="P4 - Low">P4 - Low</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category Filter *</label>
                  <select
                    required
                    value={ruleCategory}
                    onChange={(e) => setRuleCategory(e.target.value)}
                    className={`w-full rounded-lg border px-3.5 py-2 text-[13px] font-semibold text-slate-900 focus:border-[#1B45A8] cursor-pointer bg-white ${
                      !ruleCategory ? "border-amber-300 bg-amber-50/20" : "border-slate-300 bg-white"
                    }`}
                  >
                    <option value="" disabled>-- Select Category Filter --</option>
                    <option value="*">All Assigned Categories</option>
                    {availableCategories.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Target Next Assignment Group <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={ruleTargetGroupId}
                  onChange={(e) => setRuleTargetGroupId(e.target.value)}
                  className={`w-full rounded-lg border px-3.5 py-2 text-[13px] font-semibold text-slate-900 focus:border-[#1B45A8] cursor-pointer ${
                    !ruleTargetGroupId ? "border-red-300 bg-red-50/20" : "border-slate-300 bg-white"
                  }`}
                >
                  <option value="" disabled>-- Select Next Assignment Group (Mandatory) --</option>
                  {groups?.filter((g) => {
                    if (activeGroup?.customer_id) {
                      return (g.customer_id === activeGroup.customer_id && g.id !== activeGroup.id) || !g.customer_id;
                    }
                    return !g.customer_id && g.id !== activeGroup?.id;
                  }).map((g) => (
                    <option key={g.id} value={g.id}>{g.name} ({g.support_level}){!g.customer_id ? " [MSP Queue]" : ""}</option>
                  ))}
                </select>
                {!ruleTargetGroupId && (
                  <p className="text-[11px] text-red-500 font-medium mt-1">
                    * Selecting the next target assignment group is mandatory for auto transfer routing.
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-4 pb-1 border-t border-slate-100 sticky bottom-0 bg-white z-10">
                <button
                  type="button"
                  onClick={() => setIsEscalationRuleModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-[13px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createEscalationRule.isPending || updateEscalationRule.isPending}
                  className="rounded-lg bg-[#1B45A8] px-5 py-2 text-[13px] font-bold text-white hover:bg-[#153784] shadow-2xs cursor-pointer disabled:opacity-50"
                >
                  {editingEscalationRule ? "Save Rule Changes" : "Create Auto Transfer Rule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
