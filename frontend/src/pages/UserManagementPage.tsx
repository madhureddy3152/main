import React, { useState, useEffect, useMemo, type FormEvent, type MouseEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useUsers, useManagers, useCreateUser, useUpdateUser, useUpdateUserRole, useDeleteUser, checkActiveIncidentsCount, type UserAdmin } from "../hooks/useUsers";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useSupportLevels } from "../hooks/useSupportLevels";
import { useAuthStore } from "../store/authStore";
import { resolveTenantHref } from "../utils/tenantUtils";
import { useCustomers } from "../hooks/useCustomers";
import { usePlatformSettings } from "../hooks/useSettings";
import { getUserTierInfo } from "../utils/roleUtils";
import { useTenantStore } from "../store/tenantStore";
import { useCustomerContextStore } from "../store/customerContextStore";
import {
  Users as UsersIcon,
  UserPlus,
  Search,
  Edit3,
  Shield,
  CheckCircle2,
  XCircle,
  Mail,
  UserCheck,
  IdCard,
  AlertCircle,
  Clock,
  Send,
  X,
  Activity
} from "lucide-react";
import { api } from "../lib/api";
import { PaginationControl } from "../components/PaginationControl";

export function UserManagementPage() {
  const currentUser = useAuthStore((s) => s.user);
  const { data: customers } = useCustomers();
  const { data: platformSettings } = usePlatformSettings();

  const routeParams = useParams<{ customerSlug?: string; mspSlug?: string }>();
  const pathname = typeof window !== "undefined" ? window.location.pathname : "";
  const pathParts = pathname.split("/").filter(Boolean);
  const pathSlug = pathParts.length > 0 && !["dashboard", "incidents", "total-incidents", "reports", "platform", "login", "register", "customers", "contracts", "admin", "users", "sla"].includes(pathParts[0].toLowerCase()) ? pathParts[0] : "";
  const effectiveSlug = (routeParams.customerSlug || pathSlug || useTenantStore.getState().customerSlug || currentUser?.customer_slug || "").trim().toLowerCase();
  
  const selectedCustomerId = useCustomerContextStore((s) => s.selectedCustomerId);

  const activeCustomer = useMemo(() => {
    if (!customers || customers.length === 0) return null;
    if (currentUser?.customer_id) {
      return customers.find(c => c.id === currentUser.customer_id) || null;
    }
    if (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal") {
      const found = customers.find(c => c.id === selectedCustomerId);
      if (found) return found;
    }
    if (effectiveSlug) {
      const found = customers.find(c => c.slug?.toLowerCase() === effectiveSlug || c.name?.toLowerCase() === effectiveSlug);
      if (found) return found;
    }
    return null;
  }, [customers, currentUser?.customer_id, selectedCustomerId, effectiveSlug]);

  const isCustomerScope = Boolean(currentUser?.customer_id || activeCustomer);
  const isMspUser = !isCustomerScope;
  const effectiveCustomerId = currentUser?.customer_id || activeCustomer?.id || "msp_internal";

  const currentCustomer = activeCustomer || (!isMspUser ? customers?.find((c) => c.id === currentUser?.customer_id) : null);
  const organizationName = activeCustomer
    ? (activeCustomer.name || activeCustomer.slug || "Customer Organization")
    : (isMspUser
      ? (currentUser?.organization_name || "MSP Organization")
      : (currentCustomer?.name || currentUser?.customer_name || currentUser?.organization_name || "Customer Organization"));

  const supportTeamAvailable = activeCustomer
    ? (activeCustomer.support_team_available !== false)
    : (currentUser?.customer_id
      ? (customers?.find(c => c.id === currentUser.customer_id)?.support_team_available !== false)
      : (isMspUser ? true : (platformSettings?.support_team_available !== false)));

  const { data: users, isLoading } = useUsers({ customer_id: effectiveCustomerId });
  const { data: managers } = useManagers(effectiveCustomerId);
  const { data: groups } = useAssignmentGroups(
    isMspUser
      ? { owner_type: "MSP" }
      : { customer_id: effectiveCustomerId, owner_type: "CUSTOMER" }
  );
  const { data: supportLevelsList = [] } = useSupportLevels(true);
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const updateUserRole = useUpdateUserRole();
  const deleteUser = useDeleteUser();

  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [resendingUserId, setResendingUserId] = useState<string | null>(null);
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);

  const handleResendActivation = async (userId: string) => {
    try {
      setResendingUserId(userId);
      const { data } = await api.post(`/users/${userId}/resend-activation`);
      setActionSuccessMsg(data?.message || "Fresh 24-hour activation email successfully sent!");
      setTimeout(() => setActionSuccessMsg(null), 5000);
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to resend activation email.");
    } finally {
      setResendingUserId(null);
    }
  };
  const navigate = useNavigate();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [blockingModal, setBlockingModal] = useState<{ isOpen: boolean; message: string; count: number; userId: string; userEmail: string } | null>(null);
  const [editingUser, setEditingUser] = useState<UserAdmin | null>(null);

  const modalTargetCustomer = useMemo(() => {
    if (editingUser?.customer_id) {
      return customers?.find(c => c.id === editingUser.customer_id) || null;
    }
    return activeCustomer || (currentUser?.customer_id ? customers?.find(c => c.id === currentUser.customer_id) : null) || null;
  }, [editingUser, customers, activeCustomer, currentUser?.customer_id]);

  const modalSupportTeamAvailable = modalTargetCustomer
    ? (modalTargetCustomer.support_team_available !== false)
    : supportTeamAvailable;

  // Form State
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [employeeIdError, setEmployeeIdError] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState("");

  // Selected Role in Modal (Simplified: agent, problem_agent, manager, problem_manager, user, admin)
  const [selectedRoleCategory, setSelectedRoleCategory] = useState<"agent" | "problem_agent" | "manager" | "problem_manager" | "user" | "admin" | "">("");
  const [problemManagerId, setProblemManagerId] = useState("");

  // Base Account Type (retained for backward compatibility)
  const [baseAccountType, setBaseAccountType] = useState<"user" | "tech" | "admin" | "">("");

  // Incident Module Entitlement
  const [incidentAccess, setIncidentAccess] = useState(true);
  const [supportLevel, setSupportLevel] = useState("");
  const [incidentRole, setIncidentRole] = useState("incident_agent_l1");
  const [incidentGroupId, setIncidentGroupId] = useState("");
  const [incidentManagerId, setIncidentManagerId] = useState("");

  // Problem Module Entitlement
  const [problemAccess, setProblemAccess] = useState(false);
  const [problemRole, setProblemRole] = useState("problem_agent_l1");
  const [problemGroupId, setProblemGroupId] = useState("");

  const filteredUsers = users?.filter(u => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.full_name && u.full_name.toLowerCase().includes(q)) ||
      (u.email && u.email.toLowerCase().includes(q)) ||
      (u.employee_id && u.employee_id.toLowerCase().includes(q)) ||
      (u.role && u.role.toLowerCase().includes(q)) ||
      (u.reports_to_name && u.reports_to_name.toLowerCase().includes(q)) ||
      (u.group_name && u.group_name.toLowerCase().includes(q)) ||
      (u.problem_group_name && u.problem_group_name.toLowerCase().includes(q))
    );
  }) || [];

  const totalCount = filteredUsers.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const paginatedUsers = filteredUsers.slice((page - 1) * pageSize, page * pageSize);

  // Group Separation: Incident Groups vs Problem Groups
  const incidentGroups = useMemo(() => {
    return groups?.filter(g => {
      if ((g as any).is_deleted || g.is_active === false) return false;
      const mod = (g.module_type || "incident").toLowerCase();
      return mod === "incident" || mod === "both";
    }) || [];
  }, [groups]);

  // Filter Incident Groups based on selected Support Level
  const availableIncidentGroups = useMemo(() => {
    return incidentGroups.filter(g => {
      if (!supportLevel) return true;
      const sl = supportLevel.trim().toUpperCase();
      const matchedSlObj = supportLevelsList.find(s => s.level_code?.toUpperCase() === sl || s.id === supportLevel);
      if (matchedSlObj) {
        if (g.support_level_id && g.support_level_id === matchedSlObj.id) return true;
        if (g.support_level && g.support_level.trim().toUpperCase() === matchedSlObj.level_code?.trim().toUpperCase()) return true;
      }
      if (g.support_level && g.support_level.trim().toUpperCase() === sl) return true;
      if (g.support_level_id && g.support_level_id === supportLevel) return true;
      if ((g as any).support_level_code && (g as any).support_level_code.trim().toUpperCase() === sl) return true;
      return false;
    });
  }, [incidentGroups, supportLevel, supportLevelsList]);

  const handleSupportLevelChange = (newLevel: string) => {
    setSupportLevel(newLevel);
    if (newLevel) {
      const codeUpper = newLevel.toUpperCase();
      if (codeUpper === "L1") setIncidentRole("incident_agent_l1");
      else if (codeUpper === "L2") setIncidentRole("incident_agent_l2");
      else if (codeUpper === "L3") setIncidentRole("incident_agent_l3");
      else setIncidentRole(`incident_agent_${(newLevel || "l1").toLowerCase()}`);
    } else {
      setIncidentRole("incident_agent_l1");
    }

    if (incidentGroupId) {
      const currentGrp = incidentGroups.find(g => g.id === incidentGroupId);
      if (currentGrp) {
        const grpLevel = (currentGrp.support_level || "").toUpperCase();
        const grpLevelId = currentGrp.support_level_id;
        const matchedSl = supportLevelsList.find(s => (s.level_code || "").toUpperCase() === (newLevel || "").toUpperCase() || s.id === newLevel);
        const matches = (grpLevel && grpLevel === (newLevel || "").toUpperCase()) || (matchedSl && grpLevelId === matchedSl.id);
        if (!matches) {
          setIncidentGroupId("");
          setIncidentManagerId("");
        }
      }
    }
  };

  const handleIncidentGroupChange = (newGroupId: string) => {
    setIncidentGroupId(newGroupId);
    setIncidentManagerId("");
    if (newGroupId) {
      const targetGroup = incidentGroups.find(g => g.id === newGroupId);
      if (targetGroup) {
        const grpSl = targetGroup.support_level;
        const grpSlId = targetGroup.support_level_id;
        const matchedSl = supportLevelsList.find(s => s.id === grpSlId || (grpSl && (s.level_code || "").toUpperCase() === grpSl.toUpperCase()));
        if (matchedSl && matchedSl.level_code && matchedSl.level_code !== supportLevel) {
          setSupportLevel(matchedSl.level_code);
          const codeUpper = (matchedSl.level_code || "").toUpperCase();
          if (codeUpper === "L1") setIncidentRole("incident_agent_l1");
          else if (codeUpper === "L2") setIncidentRole("incident_agent_l2");
          else if (codeUpper === "L3") setIncidentRole("incident_agent_l3");
          else setIncidentRole(`incident_agent_${matchedSl.level_code.toLowerCase()}`);
        } else if (grpSl && grpSl !== supportLevel) {
          setSupportLevel(grpSl);
          const codeUpper = (grpSl || "").toUpperCase();
          if (codeUpper === "L1") setIncidentRole("incident_agent_l1");
          else if (codeUpper === "L2") setIncidentRole("incident_agent_l2");
          else if (codeUpper === "L3") setIncidentRole("incident_agent_l3");
          else setIncidentRole(`incident_agent_${grpSl.toLowerCase()}`);
        }
      }
    }
  };

  const problemGroups = useMemo(() => {
    return groups?.filter(g => {
      if ((g as any).is_deleted || g.is_active === false) return false;
      const mod = (g.module_type || "incident").toLowerCase();
      return mod === "problem" || mod === "both";
    }) || [];
  }, [groups]);

  const availableIncidentManagers = useMemo(() => {
    const list: Array<{ id: string; full_name?: string; email: string; role: string }> = [];
    const seenIds = new Set<string>();

    if (incidentGroupId) {
      const targetGroup = incidentGroups.find(g => g.id === incidentGroupId);
      if (targetGroup?.managers && targetGroup.managers.length > 0) {
        targetGroup.managers.forEach(m => {
          if (m.id !== editingUser?.id && !seenIds.has(m.id)) {
            seenIds.add(m.id);
            list.push({ id: m.id, full_name: m.full_name, email: m.email, role: m.role || "Manager" });
          }
        });
      }
    }

    return list;
  }, [incidentGroupId, incidentGroups, editingUser?.id]);

  const availableProblemManagers = useMemo(() => {
    const list: Array<{ id: string; full_name?: string; email: string; role: string }> = [];
    const seenIds = new Set<string>();

    if (problemGroupId) {
      const targetGroup = problemGroups.find(g => g.id === problemGroupId);
      if (targetGroup?.managers && targetGroup.managers.length > 0) {
        targetGroup.managers.forEach(m => {
          if (m.id !== editingUser?.id && !seenIds.has(m.id)) {
            const r = (m.role || "").toLowerCase();
            const mr = ((m as any).module_roles || []).map((x: string) => x.toLowerCase());
            if (r === "problem_manager" || mr.includes("problem_manager")) {
              seenIds.add(m.id);
              list.push({ id: m.id, full_name: m.full_name, email: m.email, role: m.role || "Problem Manager" });
            }
          }
        });
      }
    }

    return list;
  }, [problemGroupId, problemGroups, editingUser?.id]);

  const openCreateModal = () => {
    setEditingUser(null);
    setEmail("");
    setFullName("");
    setEmployeeId("");
    setEmployeeIdError("");
    setSelectedRoleCategory("");
    setBaseAccountType("");
    setIncidentAccess(false);
    setSupportLevel("");
    setIncidentRole("");
    setIncidentGroupId("");
    setIncidentManagerId("");
    setProblemAccess(false);
    setProblemRole("");
    setProblemGroupId("");
    setProblemManagerId("");
    setIsActive(true);
    setFormError("");
    setIsModalOpen(true);
  };

  const openEditModal = (user: UserAdmin) => {
    setEditingUser(user);
    setEmail(user.email);
    setFullName(user.full_name?.replace(/\s+Administrator$/i, "") || user.full_name || "");
    setEmployeeId(user.employee_id || "");
    setEmployeeIdError("");

    const r = (user.role || "").toLowerCase();
    const modRoles = (user.module_roles || []).map(mr => mr.toLowerCase());
    const allRoles = [r, ...modRoles];

    const isAdmin = ["admin", "msp_admin", "customer_admin", "administrator"].includes(r) || user.is_superuser;
    const isIncMgr = allRoles.some(x => ["incident_manager", "manager", "msp_manager"].includes(x));
    const isIncAgent = allRoles.some(x => ["incident_agent_l1", "incident_agent_l2", "incident_agent_l3", "agent", "l1_agent", "l2_engineer", "l3_engineer"].includes(x) || x.startsWith("incident_agent_"));

    if (isAdmin) {
      setSelectedRoleCategory("admin");
      setBaseAccountType("admin");
    } else if (isIncMgr) {
      setSelectedRoleCategory("manager");
      setBaseAccountType("tech");
    } else if (isIncAgent || Boolean(user.assignment_group_id)) {
      setSelectedRoleCategory("agent");
      setBaseAccountType("tech");
    } else {
      setSelectedRoleCategory("user");
      setBaseAccountType("user");
    }

    const userGroupId = user.assignment_group_id || "";
    setIncidentGroupId(userGroupId);
    setIncidentManagerId(user.reports_to_user_id || "");

    const targetGroup = groups?.find(g => g.id === userGroupId);

    let userLevel = "";
    if (user.support_level) {
      const match = supportLevelsList.find(sl => sl.level_code.toUpperCase() === user.support_level?.toUpperCase() || sl.id === user.support_level);
      userLevel = match ? match.level_code : user.support_level;
    } else if (targetGroup?.support_level) {
      const match = supportLevelsList.find(sl => sl.level_code.toUpperCase() === targetGroup.support_level?.toUpperCase() || sl.id === targetGroup.support_level);
      userLevel = match ? match.level_code : targetGroup.support_level;
    } else if (targetGroup?.support_level_id) {
      const match = supportLevelsList.find(sl => sl.id === targetGroup.support_level_id);
      if (match) userLevel = match.level_code;
    } else {
      const matchedIncRole = allRoles.find(x => x.startsWith("incident_agent_") || ["l1_agent", "l2_engineer", "l3_engineer"].includes(x));
      if (matchedIncRole) {
        if (matchedIncRole.includes("l1")) userLevel = "L1";
        else if (matchedIncRole.includes("l2")) userLevel = "L2";
        else if (matchedIncRole.includes("l3")) userLevel = "L3";
        else {
          const suffix = matchedIncRole.replace("incident_agent_", "");
          const match = supportLevelsList.find(sl => sl.level_code.toLowerCase() === suffix.toLowerCase());
          if (match) userLevel = match.level_code;
        }
      }
    }

    if (!userLevel && supportLevelsList.length > 0) {
      userLevel = supportLevelsList[0].level_code;
    }
    setSupportLevel(userLevel);

    if (userLevel) {
      const codeUpper = userLevel.toUpperCase();
      if (codeUpper === "L1") setIncidentRole("incident_agent_l1");
      else if (codeUpper === "L2") setIncidentRole("incident_agent_l2");
      else if (codeUpper === "L3") setIncidentRole("incident_agent_l3");
      else setIncidentRole(`incident_agent_${userLevel.toLowerCase()}`);
    } else {
      setIncidentRole("incident_agent_l1");
    }

    const matchedProbRole = allRoles.find(x => ["problem_agent_l1", "problem_agent_l2", "problem_agent_l3", "problem_agent"].includes(x));
    setProblemRole(matchedProbRole || "problem_agent");
    setProblemGroupId(user.problem_assignment_group_id || "");
    setProblemManagerId(user.reports_to_user_id || "");

    setIncidentAccess(isIncMgr || isIncAgent || Boolean(user.assignment_group_id));
    // setProblemAccess(isProbMgr || isProbAgent || Boolean(user.problem_assignment_group_id));

    setIsActive(user.is_active);
    setFormError("");
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (fullName && fullName.trim().length > 25) {
      setFormError("Full Name must not exceed 25 characters.");
      return;
    }

    const cleanEmpId = employeeId.trim();
    if (!editingUser) {
      if (!cleanEmpId) {
        setFormError("Employee ID is a mandatory field.");
        return;
      }
      if (cleanEmpId.length > 10) {
        setFormError("Employee ID must not exceed 10 characters.");
        return;
      }
      if (!/^[a-zA-Z0-9]+$/.test(cleanEmpId)) {
        setFormError("Employee ID must contain only alphanumeric characters (A-Z, a-z, 0-9). Spaces and special characters are not allowed.");
        return;
      }
    } else if (cleanEmpId) {
      if (cleanEmpId.length > 10) {
        setFormError("Employee ID must not exceed 10 characters.");
        return;
      }
      if (!/^[a-zA-Z0-9]+$/.test(cleanEmpId)) {
        setFormError("Employee ID must contain only alphanumeric characters (A-Z, a-z, 0-9). Spaces and special characters are not allowed.");
        return;
      }
    }

    const targetCustId = modalTargetCustomer?.id || (isMspUser ? undefined : currentUser?.customer_id);

    let effectiveRole = "user";
    let effAssignmentGroupId: string | null = null;
    let effProblemGroupId: string | null = null;
    let effReportsToId: string | null = null;

    if (!selectedRoleCategory) {
      setFormError("Role selection is mandatory. Please select an explicit role for onboarding.");
      return;
    }

    if (!modalSupportTeamAvailable && selectedRoleCategory !== "user" && selectedRoleCategory !== "admin") {
      setFormError("Internal support team is disabled for this customer organization. Only Standard End-Users or Customer Admins can be assigned.");
      return;
    }

    if (selectedRoleCategory === "agent") {
      if (!supportLevel) {
        setFormError("Please select a Support Level.");
        return;
      }
      if (!incidentGroupId) {
        setFormError("Please select an Incident Assignment Group.");
        return;
      }
      if (!incidentManagerId) {
        setFormError("Reporting Manager is mandatory for Agent onboarding. Please select a Reporting Manager.");
        return;
      }
      effectiveRole = "agent";
      effAssignmentGroupId = incidentGroupId;
      effReportsToId = incidentManagerId || null;
    } else if (selectedRoleCategory === "problem_agent") {
      if (!problemGroupId) {
        setFormError("Please select a Problem Assignment Group.");
        return;
      }
      if (!problemManagerId) {
        setFormError("Reporting Manager is mandatory for Agent onboarding. Please select a Problem Manager.");
        return;
      }
      effectiveRole = "problem_agent";
      effProblemGroupId = problemGroupId;
      effReportsToId = problemManagerId || null;
    } else if (selectedRoleCategory === "manager") {
      if (!incidentGroupId) {
        setFormError("Please select an Incident Assignment Group.");
        return;
      }
      effectiveRole = "manager";
      effAssignmentGroupId = incidentGroupId;
      effReportsToId = null;
    } else if (selectedRoleCategory === "problem_manager") {
      if (!problemGroupId) {
        setFormError("Please select a Problem Assignment Group.");
        return;
      }
      effectiveRole = "problem_manager";
      effProblemGroupId = problemGroupId;
      effReportsToId = null;
    } else if (selectedRoleCategory === "admin") {
      effectiveRole = targetCustId ? "customer_admin" : "admin";
      effAssignmentGroupId = null;
      effProblemGroupId = null;
      effReportsToId = null;
    } else {
      // user
      effectiveRole = "user";
      effAssignmentGroupId = null;
      effProblemGroupId = null;
      effReportsToId = null;
    }

    if (editingUser) {
      if ((effectiveRole.toLowerCase() !== (editingUser.role || "").toLowerCase()) || (!isActive && editingUser.is_active)) {
        try {
          const activeCount = await checkActiveIncidentsCount(editingUser.id);
          if (activeCount > 0) {
            setIsModalOpen(false);
            setBlockingModal({
              isOpen: true,
              message: !isActive && editingUser.is_active ? "Cannot deactivate user" : "Cannot change role",
              count: activeCount,
              userId: editingUser.id,
              userEmail: editingUser.email
            });
            return;
          }
        } catch (e) {
          console.error("Failed to check active incidents", e);
        }
      }
      updateUser.mutate(
        {
          id: editingUser.id,
          updates: {
            email,
            full_name: fullName,
            employee_id: cleanEmpId || undefined,
            role: effectiveRole,
            is_active: isActive,
            customer_id: targetCustId,
            assignment_group_id: effAssignmentGroupId,
            problem_assignment_group_id: effProblemGroupId,
            reports_to_user_id: effReportsToId
          }
        },
        {
          onSuccess: () => {
            setIsModalOpen(false);
            setActionSuccessMsg("User account and module roles updated successfully.");
            setTimeout(() => setActionSuccessMsg(null), 5000);
          },
          onError: (err: any) => {
            const errorDetail = err?.response?.data?.detail;
            const message = typeof errorDetail === "string"
              ? errorDetail
              : (Array.isArray(errorDetail) ? errorDetail.map((e: any) => e.msg || e.message || String(e)).join(", ") : (err?.response?.data?.message || err?.message || "Failed to update user."));
            setFormError(message);
          }
        }
      );
    } else {
      if (email.includes("@")) {
        const emailDomain = (email.trim().toLowerCase().split("@")[1] || "").trim();
        if (targetCustId) {
          const targetCustomer = customers?.find(c => c.id === targetCustId);
          if (targetCustomer && targetCustomer.domain) {
            const allowedDomain = (targetCustomer.domain.trim().toLowerCase().replace(/^@/, ""));
            if (emailDomain !== allowedDomain) {
              setFormError(`Email domain '@${emailDomain}' is not permitted for ${targetCustomer?.name || 'this customer'}. Users must have an '@${allowedDomain}' email address.`);
              return;
            }
          }
        } else if (isMspUser) {
          const mspDomain = currentUser?.email ? (currentUser.email.trim().toLowerCase().split("@")[1] || "").trim() : null;
          if (mspDomain && emailDomain !== mspDomain) {
            setFormError(`Email domain '@${emailDomain}' is not permitted for this MSP organization. MSP staff users must belong to '@${mspDomain}'.`);
            return;
          }
        }
      }

      createUser.mutate(
        {
          email,
          full_name: fullName,
          employee_id: cleanEmpId,
          role: effectiveRole,
          is_active: isActive,
          customer_id: targetCustId,
          assignment_group_id: effAssignmentGroupId || undefined,
          problem_assignment_group_id: effProblemGroupId || undefined,
          reports_to_user_id: effReportsToId || undefined
        },
        {
          onSuccess: () => {
            setIsModalOpen(false);
            setActionSuccessMsg(`Employee ${fullName} successfully onboarded.`);
            setTimeout(() => setActionSuccessMsg(null), 5000);
          },
          onError: (err: any) => {
            const errorDetail = err?.response?.data?.detail;
            const message = typeof errorDetail === "string"
              ? errorDetail
              : (Array.isArray(errorDetail) ? errorDetail.map((e: any) => e.msg || e.message || String(e)).join(", ") : (err?.response?.data?.message || err?.message || "Failed to create user."));
            setFormError(message);
          }
        }
      );
    }
  };


  const handleDelete = async (id: string) => {
    if (confirm("Are you sure you want to disable this user account?")) {
      const targetUser = users?.find(u => u.id === id);
      try {
        const activeCount = await checkActiveIncidentsCount(id);
        if (activeCount > 0) {
          setBlockingModal({
            isOpen: true,
            message: "Cannot disable user account",
            count: activeCount,
            userId: id,
            userEmail: targetUser?.email || ""
          });
          return;
        }
      } catch (e) {
        console.error("Failed to check active incidents", e);
      }

      deleteUser.mutate(id, {
        onSuccess: () => {
          setActionSuccessMsg("User account disabled successfully.");
          setTimeout(() => setActionSuccessMsg(null), 5000);
        },
        onError: (err: any) => {
          alert(
            typeof err?.response?.data?.detail === "string"
              ? err.response.data.detail
              : (Array.isArray(err?.response?.data?.detail) ? err.response.data.detail[0]?.msg : err?.message) || "You are not authorized to manage users outside your organization."
          );
        }
      });
    }
  };

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px] flex items-center gap-2.5">
            <UsersIcon className="h-6 w-6 text-brand-600" />
            User & Team Onboarding Administration
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1">
            Enterprise user onboarding with dynamic hierarchy: Role → Support Level → Assignment Group → Reporting Manager.
          </p>
        </div>

        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1B45A8] px-4 py-2.5 text-[13px] font-bold text-white shadow-sm hover:bg-[#153784] transition cursor-pointer"
        >
          <UserPlus className="h-4 w-4" /> Onboard Agent / User
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-80">
            <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name, emp ID, email, manager, role..."
              className="w-full rounded-lg border border-gray-300 pl-9 pr-3 py-2 text-[13px] focus:border-[#1B45A8] focus:ring-[#1B45A8] shadow-sm"
            />
          </div>
        </div>

        <span className="text-[13px] font-bold text-gray-500">
          Total Users: {filteredUsers?.length || 0}
        </span>
      </div>

      {actionSuccessMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[13px] font-bold flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{actionSuccessMsg}</span>
          </div>
          <button onClick={() => setActionSuccessMsg(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* User Table */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50 text-[13px] font-bold uppercase text-gray-500 tracking-wider">
            <tr>
              <th className="px-6 py-3.5 text-left text-[13px] font-bold uppercase text-gray-500">Employee & ID</th>
              <th className="px-6 py-3.5 text-left text-[13px] font-bold uppercase text-gray-500">Role & Access</th>
              <th className="px-6 py-3.5 text-left text-[13px] font-bold uppercase text-gray-500">Reporting Manager</th>
              <th className="px-6 py-3.5 text-left text-[13px] font-bold uppercase text-gray-500">Status</th>
              <th className="px-6 py-3.5 text-right text-[13px] font-bold uppercase text-gray-500">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 text-[13px]">
            {isLoading ? (
              <tr><td colSpan={5} className="p-8 text-center text-[13px] text-gray-500">Loading employee directory...</td></tr>
            ) : filteredUsers?.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-[13px] text-gray-500">No users found matching query.</td></tr>
            ) : (
              null
            )}
            {!isLoading && paginatedUsers.map((u) => (
              <tr key={u.id} className="hover:bg-gray-50 transition">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-lg bg-[#EEF6FD] border border-[#CFE3F6] flex items-center justify-center font-bold text-[#1B45A8] text-[13px]">
                      {(u.full_name?.replace(/\s+Administrator$/i, "") || u.full_name || u.email).charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="font-bold text-gray-900 text-[15px] flex items-center gap-1.5">
                        {u.full_name?.replace(/\s+Administrator$/i, "") || u.full_name || "Unnamed User"}
                        {u.is_primary_admin && (
                          <span className="bg-[#EEF6FD] text-[#1B45A8] text-[11px] font-extrabold px-1.5 py-0.5 rounded border border-[#CFE3F6]">
                            PRIMARY ADMIN
                          </span>
                        )}
                      </div>
                      <div className="text-gray-500 text-[13px] flex items-center gap-2 font-mono">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <Mail className="h-4 w-4 text-gray-400 shrink-0" />
                          <span className="truncate">{u.email}</span>
                        </span>
                        {u.employee_id && (
                          <span className="text-[11px] text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded font-mono font-medium shrink-0">
                            ID: {u.employee_id}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-6 py-4">
                  {(() => {
                    const tierInfo = getUserTierInfo(u);
                    let badgeStyle = "bg-gray-100 text-gray-700 border-gray-200";
                    let primaryLabel = "User";

                    if (tierInfo.isAdmin || tierInfo.isCustomerAdmin) {
                      badgeStyle = "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]";
                      primaryLabel = tierInfo.isCustomerAdmin ? "Customer Admin" : "MSP Admin";
                    } else if (u.role === "incident_manager" || u.role === "manager" || tierInfo.isIncidentManager || tierInfo.isManager) {
                      badgeStyle = "bg-blue-50 text-blue-700 border-blue-200";
                      primaryLabel = "Manager";
                    } else if (
                      u.role === "agent" ||
                      u.role === "customer_agent" ||
                      u.role === "incident_agent_l1" ||
                      u.role === "incident_agent_l2" ||
                      u.role === "incident_agent_l3" ||
                      tierInfo.isIncidentAgent ||
                      tierInfo.isL1Agent ||
                      tierInfo.isL2Engineer ||
                      tierInfo.isL3Engineer
                    ) {
                      badgeStyle = "bg-sky-50 text-sky-700 border-sky-200";
                      primaryLabel = "Agent";
                    } else {
                      badgeStyle = "bg-slate-100 text-slate-700 border-slate-200";
                      primaryLabel = "User";
                    }

                    return (
                      <div className="flex flex-col gap-1 items-start">
                        {u.has_itsm_access !== false ? (
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[12px] font-bold border ${badgeStyle}`}>
                            <Shield className="h-3.5 w-3.5 shrink-0" />
                            {primaryLabel}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[12px] font-medium text-slate-500 bg-slate-100 border border-slate-200">
                            No ITSM Access
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </td>
                <td className="px-6 py-4 text-[13px] font-bold text-[#1B45A8]">
                  {u.reports_to_name ? (
                    <span className="flex items-center gap-1.5">
                      <UserCheck className="h-4 w-4 text-[#1B45A8]" />
                      {u.reports_to_name}
                    </span>
                  ) : (
                    <span className="text-gray-400 italic font-normal text-[13px]">None Assigned</span>
                  )}
                </td>
                <td className="px-6 py-4">
                  {(() => {
                    const isTargetMainAdmin = u.is_primary_admin || u.is_superuser || u.id === currentUser?.id;

                    const handleToggleStatus = async (e: MouseEvent) => {
                      e.stopPropagation();
                      if (isTargetMainAdmin) {
                        return;
                      }
                      const newStatus = !u.is_active;

                      if (!newStatus) {
                        try {
                          const activeCount = await checkActiveIncidentsCount(u.id);
                          if (activeCount > 0) {
                            setBlockingModal({
                              isOpen: true,
                              message: "Cannot disable user account",
                              count: activeCount,
                              userId: u.id,
                              userEmail: u.email
                            });
                            return;
                          }
                        } catch (e) {
                          console.error("Failed to check active incidents", e);
                        }
                      }

                      updateUser.mutate(
                        { id: u.id, updates: { is_active: newStatus } },
                        {
                          onSuccess: () => {
                            setActionSuccessMsg(`User status updated to ${newStatus ? 'Active' : 'Disabled'}.`);
                            setTimeout(() => setActionSuccessMsg(null), 5000);
                          },
                          onError: (err: any) => {
                            alert(
                              typeof err?.response?.data?.detail === "string"
                                ? err.response.data.detail
                                : (Array.isArray(err?.response?.data?.detail) ? err.response.data.detail[0]?.msg : err?.message) || "You are not authorized to manage users outside your organization."
                            );
                          }
                        }
                      );
                    };

                    if (u.activation_status === "Pending Activation") {
                      return (
                        <span className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[13px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]">
                          <Clock className="h-3.5 w-3.5 text-[#1B45A8]" /> Pending Activation
                        </span>
                      );
                    }
                    if (u.activation_status === "Expired") {
                      return (
                        <span className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[13px] font-bold bg-red-50 text-red-800 border border-red-200">
                          <AlertCircle className="h-3.5 w-3.5 text-red-600" /> Link Expired
                        </span>
                      );
                    }

                    if (u.activation_status === "Pending Activation") {
                      return (
                        <span
                          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[13px] font-bold border bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]"
                          title="Onboarding activation link sent (valid for 24 hours)"
                        >
                          <Clock className="h-3.5 w-3.5 text-[#1B45A8]" /> Pending (24h)
                        </span>
                      );
                    }

                    if (u.activation_status === "Expired") {
                      return (
                        <span
                          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[13px] font-bold border bg-red-50 text-red-700 border-red-200"
                          title="24-hour activation link has expired. Resend link to activate."
                        >
                          <XCircle className="h-3.5 w-3.5 text-red-600" /> Expired (24h)
                        </span>
                      );
                    }

                    return (
                      <button
                        type="button"
                        onClick={handleToggleStatus}
                        disabled={isTargetMainAdmin || updateUser.isPending}
                        title={
                          isTargetMainAdmin
                            ? "Status is locked for this account"
                            : u.is_active
                              ? "Click to disable user account"
                              : "Click to activate user account"
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[13px] font-bold border transition cursor-pointer active:scale-95 ${isTargetMainAdmin ? "opacity-60 cursor-not-allowed" : "hover:shadow-xs"
                          } ${u.is_active
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                            : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
                          }`}
                      >
                        {u.is_active ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Active
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3.5 w-3.5 text-slate-400" /> Disabled
                          </>
                        )}
                      </button>
                    );
                  })()}
                </td>
                <td className="px-6 py-4 text-right space-x-2">
                  {(() => {
                    const isTargetMainAdmin = u.is_primary_admin || u.is_superuser;
                    if (isTargetMainAdmin) {
                      return null;
                    }

                    const isPendingOrExpired = u.activation_status === "Pending Activation" || u.activation_status === "Expired";

                    return (
                      <>
                        {isPendingOrExpired && (
                          <button
                            onClick={() => handleResendActivation(u.id)}
                            disabled={resendingUserId === u.id}
                            className="p-1.5 text-[#1B45A8] hover:text-[#153784] hover:bg-[#EEF6FD] rounded-lg transition cursor-pointer"
                            title="Resend 24-Hour Activation Link"
                          >
                            <Send className={`h-4 w-4 ${resendingUserId === u.id ? "animate-pulse text-[#5CBFED]" : ""}`} />
                          </button>
                        )}
                        <button
                          onClick={() => openEditModal(u)}
                          className="p-1.5 text-gray-400 hover:text-brand-600 rounded-lg hover:bg-gray-100 transition cursor-pointer"
                          title="Edit User Account"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      </>
                    );
                  })()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Pagination Control Footer */}
        <div className="border-t border-gray-200 bg-gray-50/50 px-4 py-2">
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
            itemLabel="users"
          />
        </div>
      </div>

      {/* Onboarding & Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-white rounded-lg shadow-2xl border border-gray-200 overflow-hidden my-auto">
            <div className="p-5 border-b border-gray-100 flex items-center justify-between shrink-0 bg-slate-50/60">
              <h2 className="text-[15px] font-extrabold text-gray-900">
                {editingUser ? "Edit User Account" : "Onboard New Employee"}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1 hover:bg-gray-200/60 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1 text-[13px]">
              {formError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[13px] font-bold flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {formError}
                </div>
              )}
              {(editingUser?.is_primary_admin || editingUser?.is_superuser) && (
                <div className="p-3 rounded-lg bg-[#EEF6FD] border border-[#CFE3F6] text-[#1B45A8] text-[13px] font-bold flex items-center gap-2">
                  <Shield className="h-4 w-4 shrink-0 text-[#1B45A8]" />
                  🔒 Main Administrator account details and role are permanently locked.
                </div>
              )}

              <div>
                <label className="block text-[13px] font-bold text-gray-700 mb-1">
                  Full Name <span className="text-red-500">*</span>
                  <span className="text-gray-400 font-normal ml-1">(Max 25 chars)</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={25}
                  disabled={editingUser?.is_primary_admin || editingUser?.is_superuser}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value.slice(0, 25))}
                  placeholder="e.g. Rahul Sharma"
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] focus:border-brand-500 focus:ring-brand-500 disabled:bg-gray-100 disabled:text-gray-600 disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[13px] font-bold text-gray-700">
                    Employee ID <span className="text-red-500">*</span>
                    <span className="text-gray-400 font-normal ml-1">(Max 10 alphanumeric)</span>
                  </label>
                  <span className={`text-[11px] font-mono font-bold ${employeeId.length > 10 ? "text-[#B91C1C] font-extrabold" : employeeId.length === 10 ? "text-[#1B45A8]" : "text-gray-400"}`}>
                    {employeeId.length}/10
                  </span>
                </div>
                <input
                  type="text"
                  required={!editingUser}
                  maxLength={10}
                  disabled={!!editingUser || editingUser?.is_primary_admin || editingUser?.is_superuser}
                  value={employeeId}
                  onChange={(e) => {
                    const raw = e.target.value.slice(0, 10);
                    setEmployeeId(raw);
                    if (raw && !/^[a-zA-Z0-9]+$/.test(raw)) {
                      setEmployeeIdError("Employee ID must contain only alphanumeric characters (A-Z, a-z, 0-9). Spaces and special characters are not allowed.");
                    } else {
                      setEmployeeIdError("");
                    }
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    const pasted = e.clipboardData.getData("text").slice(0, 10);
                    setEmployeeId(pasted);
                    if (pasted && !/^[a-zA-Z0-9]+$/.test(pasted)) {
                      setEmployeeIdError("Employee ID must contain only alphanumeric characters (A-Z, a-z, 0-9). Spaces and special characters are not allowed.");
                    } else {
                      setEmployeeIdError("");
                    }
                  }}
                  placeholder="e.g. EMP1001"
                  className={`w-full rounded-lg border px-3.5 py-2 text-[13px] font-mono focus:border-brand-500 focus:ring-brand-500 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed ${
                    employeeIdError ? "border-red-400 bg-red-50/50" : "border-gray-300"
                  }`}
                />
                {employeeIdError && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <span className="inline-block">✕</span> {employeeIdError}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[13px] font-bold text-gray-700 mb-1">
                  Official Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  disabled={!!editingUser || editingUser?.is_primary_admin || editingUser?.is_superuser}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. user@company.com"
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] focus:border-brand-500 focus:ring-brand-500 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                />
              </div>

              {/* Organization Scope */}
              <div>
                <label className="block text-[13px] font-bold text-gray-700 mb-1">
                  Organization Scope
                </label>
                <div className="w-full rounded-lg bg-gray-100 border border-gray-200 px-3.5 py-2 text-[13px] font-bold text-gray-700">
                  {editingUser
                    ? (editingUser.customer_id
                      ? (customers?.find(c => c.id === editingUser.customer_id)?.name ? `Customer: ${customers.find(c => c.id === editingUser.customer_id)?.name}` : "Customer Organization")
                      : "MSP Internal Organization")
                    : organizationName}
                </div>
              </div>

              {/* Role Selection */}
              <div>
                <label className="block text-[13px] font-bold text-gray-700 mb-1">
                  Role <span className="text-red-500">*</span>
                </label>
                <select
                  value={selectedRoleCategory}
                  onChange={(e) => {
                    const newRole = e.target.value as any;
                    setSelectedRoleCategory(newRole);
                    if ((newRole === "agent" || newRole === "manager") && !incidentGroupId && incidentGroups.length > 0) {
                      setIncidentGroupId(incidentGroups[0].id);
                    }
                    if ((newRole === "agent" || newRole === "manager") && !incidentGroupId && incidentGroups.length > 0) {
                      setIncidentGroupId(incidentGroups[0].id);
                    }
                  }}
                  disabled={editingUser?.is_primary_admin || editingUser?.is_superuser}
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] focus:border-brand-500 focus:ring-brand-500 disabled:bg-gray-100 disabled:text-gray-600 font-bold bg-white cursor-pointer"
                >
                  <option value="">-- Select Role --</option>
                  {modalSupportTeamAvailable && (
                    <>
                      <option value="agent">Agent</option>
                      <option value="manager">Manager</option>
                    </>
                  )}
                  <option value="user">User (Standard End-User)</option>
                  <option value="admin">
                    {isMspUser && !modalTargetCustomer ? "Admin (MSP Admin)" : "Admin (Customer Admin)"}
                  </option>
                </select>
              </div>

              {/* Contextual Fields: Agent */}
              {selectedRoleCategory === "agent" && (
                <div className="space-y-3.5 p-3.5 rounded-lg border border-blue-200 bg-blue-50/30">
                  <div>
                    <label className="block text-[12px] font-bold text-slate-700 mb-1">
                      Support Level <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={supportLevel}
                      onChange={(e) => handleSupportLevelChange(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-[12.5px] font-semibold text-slate-800 bg-white focus:border-blue-500 cursor-pointer"
                    >
                      <option value="">-- Select Support Level --</option>
                      {supportLevelsList.length === 0 ? (
                        <option value="" disabled>No configured support levels found</option>
                      ) : (
                        supportLevelsList.map((sl) => (
                          <option key={sl.id} value={sl.level_code}>
                            {sl.level_code}{sl.level_name ? ` (${sl.level_name})` : ""}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[12px] font-bold text-slate-700 mb-1">
                      Assignment Group <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={incidentGroupId}
                      onChange={(e) => handleIncidentGroupChange(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-[12.5px] font-semibold text-slate-800 bg-white focus:border-blue-500 cursor-pointer"
                    >
                      <option value="">-- Select Incident Assignment Group --</option>
                      {availableIncidentGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} {g.support_level ? `(${g.support_level})` : ""}
                        </option>
                      ))}
                    </select>
                    {availableIncidentGroups.length === 0 && (
                      <p className="mt-1 text-[11px] text-amber-700 font-medium">
                        ⚠️ {supportLevel ? `No active Incident Assignment Groups configured for support level ${supportLevel}.` : "No active Incident Assignment Groups found."}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[12px] font-bold text-slate-700 mb-1">
                      Reporting Manager <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={incidentManagerId}
                      onChange={(e) => setIncidentManagerId(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-[12.5px] font-semibold text-slate-800 bg-white focus:border-blue-500 cursor-pointer"
                    >
                      <option value="">-- Select Reporting Manager --</option>
                      {!incidentGroupId ? (
                        <option value="" disabled>Please select an Incident Assignment Group first</option>
                      ) : availableIncidentManagers.length === 0 ? (
                        <option value="" disabled>No Manager configured for this Assignment Group</option>
                      ) : (
                        availableIncidentManagers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name || m.email} ({m.role.toUpperCase()})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>
              )}

              {/* Contextual Fields: Manager */}
              {selectedRoleCategory === "manager" && (
                <div className="space-y-3.5 p-3.5 rounded-lg border border-blue-200 bg-blue-50/30">
                  <div>
                    <label className="block text-[12px] font-bold text-slate-700 mb-1">
                      Assignment Group <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={incidentGroupId}
                      onChange={(e) => setIncidentGroupId(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-[12.5px] font-semibold text-slate-800 bg-white focus:border-blue-500 cursor-pointer"
                    >
                      <option value="">-- Select Incident Assignment Group --</option>
                      {incidentGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} {g.support_level ? `(${g.support_level})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="isActiveCheck"
                  checked={isActive}
                  disabled={editingUser?.is_primary_admin || editingUser?.is_superuser}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-gray-300 text-brand-600 focus:ring-brand-500 disabled:opacity-50 disabled:cursor-not-allowed"
                />
                <label htmlFor="isActiveCheck" className="text-[13px] font-bold text-gray-700">Account Active</label>
              </div>

              {!editingUser && (
                <p className="text-[11px] text-gray-500 italic bg-gray-50 p-2.5 rounded-lg border border-gray-200">
                  ℹ️ A secure temporary password will be generated automatically and dispatched to the employee&apos;s official email along with login instructions.
                </p>
              )}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-lg px-4 py-2 text-[13px] font-bold text-gray-600 hover:bg-gray-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                {!(editingUser?.is_primary_admin || editingUser?.is_superuser) && (
                  <button
                    type="submit"
                    disabled={createUser.isPending || updateUser.isPending}
                    className="rounded-lg bg-[#1B45A8] px-4 py-2 text-[13px] font-bold text-white shadow-sm hover:bg-[#153784] transition cursor-pointer"
                  >
                    {editingUser ? "Save Changes" : "Onboard Account"}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Blocking Modal */}
      {blockingModal?.isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-lg shadow-2xl w-full max-w-md overflow-hidden transform transition-all">
            <div className="bg-red-50 p-6 flex flex-col items-center justify-center text-center border-b border-red-100">
              <div className="bg-red-100 p-3 rounded-full mb-3">
                <AlertCircle className="h-8 w-8 text-red-600" />
              </div>
              <h3 className="text-xl font-extrabold text-red-900">{blockingModal.message}</h3>
              <p className="text-red-700 text-sm mt-2 font-medium">
                This user currently has <span className="font-bold text-red-900">{blockingModal.count}</span> active incidents assigned to them. 
                They must be reassigned before proceeding.
              </p>
            </div>
            <div className="p-4 bg-gray-50 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setBlockingModal(null)}
                className="rounded-lg px-4 py-2 text-[13px] font-bold text-gray-700 bg-white border border-gray-300 hover:bg-gray-100 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setBlockingModal(null);
                  navigate(resolveTenantHref(`/total-incidents?search=${encodeURIComponent(blockingModal.userEmail)}`, currentUser));
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-[13px] font-bold text-white shadow-sm hover:bg-red-700 transition cursor-pointer flex items-center gap-2"
              >
                View & Reassign Incidents
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
