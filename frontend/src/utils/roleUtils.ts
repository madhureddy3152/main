import type { AuthUser } from "../store/authStore";

export interface UserTierInfo {
  roleKey: string;
  tierLabel: string;
  isPlatformAdmin: boolean;
  isMspUser: boolean;
  isCustomerAdmin: boolean;
  isEmployee: boolean;
  isL1Agent: boolean;
  isL2Engineer: boolean;
  isL3Engineer: boolean;
  isManager: boolean;
  isProblemManager: boolean;
  isProblemAgent: boolean;
  isIncidentManager: boolean;
  isIncidentAgent: boolean;
  isAdmin: boolean;
  isEndUser: boolean;
  isUser: boolean;
}

const EMPTY: UserTierInfo = {
  roleKey: "user",
  tierLabel: "End User",
  isPlatformAdmin: false,
  isMspUser: false,
  isCustomerAdmin: false,
  isEmployee: true,
  isL1Agent: false,
  isL2Engineer: false,
  isL3Engineer: false,
  isManager: false,
  isProblemManager: false,
  isProblemAgent: false,
  isIncidentManager: false,
  isIncidentAgent: false,
  isAdmin: false,
  isEndUser: true,
  isUser: true,
};

export function getUserTierInfo(user: AuthUser | null | undefined): UserTierInfo {
  if (!user) return EMPTY;

  const rawRole = (user.role || "").toLowerCase().trim();
  const role = rawRole.replace(/[\s_-]+/g, ""); // "customer_admin", "customer admin", "customeradmin" -> "customeradmin"
  const supportLevel = (user.support_level || "").toLowerCase().trim();
  const groupName = (user.group_name || "").toLowerCase().trim();
  const roleType = (user.role_type || "").toLowerCase().trim();

  const isCustomerScoped = !!user.customer_id || !!user.customer_slug || roleType === "customer";

  const moduleRoles: string[] = Array.isArray((user as any).module_roles)
    ? (user as any).module_roles.map((r: string) => String(r).toLowerCase().replace(/[\s_-]+/g, ""))
    : [];

  // In this application there is no platform admin / super admin / platform related user
  const isPlatformAdmin = false;

  // Customer Admin = role is customeradmin OR (isCustomerScoped AND role is admin / administrator / mspadmin)
  // roleType === "customer" alone is NOT sufficient — must also have an admin-level role
  const isCustomerAdmin = (
    role === "customeradmin" ||
    (roleType === "customer" && (
      role === "admin" ||
      role === "administrator" ||
      role === "mspadmin" ||
      role === "customeradmin"
    )) ||
    (isCustomerScoped && (
      role === "admin" ||
      role === "administrator" ||
      role === "mspadmin"
    ))
  );

  // Explicit hidden Problem roles resolve to Standard End User while Problem Management is hidden.
  // Any unrecognized or "issue" role must also fall back to End User rather than staff/agent.
  const isHiddenProblemRole = (val: string) => {
    const clean = val.toLowerCase().trim();
    const norm = clean.replace(/[\s_-]+/g, "");
    return norm === "problem" || norm.startsWith("problemmanager") || norm.startsWith("problemagent");
  };

  const isPrimaryProblemRole = isHiddenProblemRole(rawRole);
  const effectiveRawRole = isPrimaryProblemRole ? "" : rawRole;
  const effectiveRole = isPrimaryProblemRole ? "" : role;
  const effectiveModuleRoles = moduleRoles.filter((r) => !isHiddenProblemRole(r));

  const knownOperationalRoles = [
    "manager", "itsmmanager", "incidentmanager", "mspmanager", "supportmanager", "deptmanager",
    "l1agent", "agent", "itsmagent", "customeragent", "agentl1", "l1",
    "incidentagent", "incidentagentl1", "incidentagentl2", "incidentagentl3",
    "technician", "supportagent", "servicedesk", "l2engineer", "l2", "agentl2",
    "l3engineer", "l3"
  ];

  const isOperationalRole = (
    knownOperationalRoles.includes(effectiveRole) ||
    effectiveRawRole.startsWith("incident_agent_") ||
    effectiveRole.startsWith("incidentagent") ||
    (!isPrimaryProblemRole && (
      Boolean((user as any).assignment_group_id) ||
      Boolean(user.group_name) ||
      Boolean(user.support_level)
    )) ||
    effectiveModuleRoles.some((r) =>
      knownOperationalRoles.includes(r) ||
      r.startsWith("incidentagent") ||
      r.startsWith("incident_agent_")
    )
  );

  const isAdminRole = isCustomerAdmin || (
    effectiveRole === "admin" ||
    effectiveRole === "mspadmin" ||
    effectiveRole === "administrator" ||
    effectiveRole === "itsmadmin" ||
    effectiveRole === "superadmin" ||
    effectiveRole === "platformadmin" ||
    effectiveRole === "tenantadmin"
  );

  // Problem Management is hidden: problem-only roles must always resolve to End User
  const isProblemManagerRole = false;
  const isProblemAgentRole = false;

  const isExplicitUser = !isCustomerAdmin && !isAdminRole && !isOperationalRole && (
    effectiveRole === "user" ||
    effectiveRole === "enduser" ||
    effectiveRole === "employee" ||
    effectiveRole === "itsmemployee" ||
    effectiveRole === "customeruser" ||
    effectiveRole === "viewer" ||
    roleType === "employee"
  );

  const isManagerRole = !isCustomerAdmin && !isAdminRole && !isExplicitUser && (
    effectiveRole === "manager" ||
    effectiveRole === "itsmmanager" ||
    effectiveRole === "incidentmanager" ||
    effectiveRole === "mspmanager" ||
    effectiveRole === "supportmanager" ||
    effectiveRole === "deptmanager" ||
    effectiveModuleRoles.includes("manager") ||
    effectiveModuleRoles.includes("incidentmanager")
  );

  const isL3Role = !isCustomerAdmin && !isAdminRole && !isManagerRole && !isExplicitUser && (
    effectiveRole === "l3engineer" || effectiveRole === "l3" || effectiveRole === "incidentagentl3" ||
    (!isPrimaryProblemRole && (supportLevel.includes("l3") || groupName.includes("l3"))) ||
    effectiveModuleRoles.includes("incidentagentl3") || effectiveModuleRoles.includes("l3engineer")
  );
  const isL2Role = !isCustomerAdmin && !isAdminRole && !isManagerRole && !isL3Role && !isExplicitUser && (
    effectiveRole === "l2engineer" || effectiveRole === "l2" || effectiveRole === "agentl2" || effectiveRole === "incidentagentl2" ||
    (!isPrimaryProblemRole && (supportLevel.includes("l2") || groupName.includes("l2"))) ||
    effectiveModuleRoles.includes("incidentagentl2") || effectiveModuleRoles.includes("l2engineer")
  );
  const isL1Role = !isCustomerAdmin && !isAdminRole && !isManagerRole && !isL3Role && !isL2Role && !isExplicitUser && (
    effectiveRole === "l1agent" || effectiveRole === "agent" || effectiveRole === "itsmagent" || effectiveRole === "customeragent" ||
    effectiveRole === "agentl1" || effectiveRole === "l1" || effectiveRole === "incidentagentl1" || effectiveRole === "incidentagent" ||
    effectiveRole === "technician" || effectiveRole === "supportagent" || effectiveRole === "servicedesk" ||
    (!isPrimaryProblemRole && (supportLevel.includes("l1") || supportLevel.includes("agent") || groupName.includes("l1") || groupName.includes("support"))) ||
    effectiveModuleRoles.includes("incidentagentl1") || effectiveModuleRoles.includes("l1agent") ||
    effectiveRole.startsWith("incidentagent") || effectiveRawRole.startsWith("incident_agent_") ||
    effectiveModuleRoles.some((r) => r.startsWith("incidentagent") || r.startsWith("incident_agent_")) ||
    isOperationalRole
  );

  const isAgentOrSupport = isL3Role || isL2Role || isL1Role || isManagerRole;
  // Default fallback: any unrecognized/issue or hidden problem role resolves to Employee / End User
  const isEmployee = !isCustomerAdmin && !isAdminRole && !isAgentOrSupport;

  // isMspUser = true ONLY for pure MSP-side staff with NO customer_id.
  // Users with customer_id are customer-context agents (even if they also have msp_id).
  const isMspUser = !user.customer_id && !isCustomerScoped && !isCustomerAdmin && !isEmployee;

  // Customer Admin
  if (isCustomerAdmin) {
    return {
      ...EMPTY,
      roleKey: "customer_admin",
      tierLabel: "Admin",
      isPlatformAdmin: false,
      isMspUser: false,
      isCustomerAdmin: true,
      isEmployee: false,
      isAdmin: true,
      isProblemManager: false,
      isProblemAgent: false,
      isIncidentManager: false,
      isIncidentAgent: false,
      isEndUser: false,
      isUser: false,
    };
  }

  // MSP Admin
  if (isAdminRole) {
    return {
      ...EMPTY,
      roleKey: "admin",
      tierLabel: "Admin",
      isPlatformAdmin: false,
      isMspUser,
      isCustomerAdmin: false,
      isEmployee: false,
      isAdmin: true,
      isProblemManager: false,
      isProblemAgent: false,
      isIncidentManager: false,
      isIncidentAgent: false,
      isEndUser: false,
      isUser: false,
    };
  }

  // Problem Management is hidden: Problem-only roles already fell through to Employee above.
  // Customer Employee / Standard End-User (Self-Service Portal)
  if (isEmployee || isExplicitUser) {
    return {
      ...EMPTY,
      roleKey: "user",
      tierLabel: "User",
      isPlatformAdmin: false,
      isMspUser: false,
      isCustomerAdmin: false,
      isEmployee: true,
      isAdmin: false,
      isEndUser: true,
      isUser: true,
    };
  }

  // Incident Manager
  if (isManagerRole) {
    return {
      ...EMPTY,
      roleKey: "manager",
      tierLabel: "Incident Manager",
      isPlatformAdmin: false,
      isMspUser,
      isCustomerAdmin: false,
      isEmployee: false,
      isManager: true,
      isIncidentManager: true,
      isIncidentAgent: true,
      isProblemManager: false,
      isProblemAgent: false,
      isAdmin: false,
      isEndUser: false,
      isUser: false,
    };
  }

  if (isL3Role) {
    return {
      ...EMPTY,
      roleKey: "l3_engineer",
      tierLabel: "Incident Agent (L3)",
      isPlatformAdmin: false,
      isMspUser,
      isCustomerAdmin: false,
      isEmployee: false,
      isL3Engineer: true,
      isIncidentAgent: true,
      isProblemAgent: false,
      isProblemManager: false,
      isAdmin: false,
      isEndUser: false,
      isUser: false,
    };
  }

  if (isL2Role) {
    return {
      ...EMPTY,
      roleKey: "l2_engineer",
      tierLabel: "Incident Agent (L2)",
      isPlatformAdmin: false,
      isMspUser,
      isCustomerAdmin: false,
      isEmployee: false,
      isL2Engineer: true,
      isIncidentAgent: true,
      isProblemAgent: false,
      isProblemManager: false,
      isAdmin: false,
      isEndUser: false,
      isUser: false,
    };
  }

  if (isL1Role) {
    const customLvl = (user.support_level || (effectiveRawRole.startsWith("incident_agent_") ? effectiveRawRole.replace("incident_agent_", "") : "")).toUpperCase();
    const dynamicLabel = customLvl ? `Incident Agent (${customLvl})` : "Incident Agent (L1)";
    return {
      ...EMPTY,
      roleKey: effectiveRawRole || "l1_agent",
      tierLabel: dynamicLabel,
      isPlatformAdmin: false,
      isMspUser,
      isCustomerAdmin: false,
      isEmployee: false,
      isL1Agent: true,
      isIncidentAgent: true,
      isProblemAgent: false,
      isProblemManager: false,
      isAdmin: false,
      isEndUser: false,
      isUser: false,
    };
  }

  // Fallback: End User
  return EMPTY;
}

export function formatSlaDisplayName(name?: string | null): string {
  if (!name || name.trim() === "" || name.toLowerCase() === "none") return "None";
  const clean = name.replace(/\s*-\s*P[1-4](\s*-\s*.*)?$/i, "").trim();
  return clean || name.trim();
}

export function getReportingRoleType(
  user: AuthUser | null | undefined
): "msp_admin" | "customer_admin" | "manager" | "agent" | "end_user" {
  if (!user) return "end_user";
  const tier = getUserTierInfo(user);
  if (tier.isCustomerAdmin) return "customer_admin";
  if (tier.isAdmin) return "msp_admin";

  if (tier.isManager || tier.isIncidentManager) {
    return "manager";
  }

  if (
    tier.isIncidentAgent ||
    tier.isL1Agent ||
    tier.isL2Engineer ||
    tier.isL3Engineer
  ) {
    return "agent";
  }

  return "end_user";
}
