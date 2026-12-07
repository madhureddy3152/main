import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import { MainLayout } from "./layouts/MainLayout";
import { ProtectedRoute, RoleRoute } from "./components/ProtectedRoute";
import { ErrorBoundary } from "./components/ErrorBoundary";

// Lazy-loaded page components for on-demand module loading
const LoginPage = lazy(() => import("./pages/LoginPage").then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import("./pages/RegisterPage").then((m) => ({ default: m.RegisterPage })));
const Dashboard = lazy(() => import("./pages/Dashboard").then((m) => ({ default: m.Dashboard })));
const IncidentManagement = lazy(() => import("./pages/IncidentManagement").then((m) => ({ default: m.IncidentManagement })));
const IncidentDetail = lazy(() => import("./pages/IncidentDetail").then((m) => ({ default: m.IncidentDetail })));
const AvailableQueue = lazy(() => import("./pages/AvailableQueue").then((m) => ({ default: m.AvailableQueue })));
const MyQueue = lazy(() => import("./pages/MyQueue").then((m) => ({ default: m.MyQueue })));
const TeamQueue = lazy(() => import("./pages/TeamQueue").then((m) => ({ default: m.TeamQueue })));
const AssignmentGroups = lazy(() => import("./pages/AssignmentGroups").then((m) => ({ default: m.AssignmentGroups })));
const ReportsPage = lazy(() => import("./pages/ReportsPage").then((m) => ({ default: m.ReportsPage })));
const KnowledgeBase = lazy(() => import("./pages/KnowledgeBase").then((m) => ({ default: m.KnowledgeBase })));
const ProfilePage = lazy(() => import("./pages/ProfilePage").then((m) => ({ default: m.ProfilePage })));
const UserManagementPage = lazy(() => import("./pages/UserManagementPage").then((m) => ({ default: m.UserManagementPage })));
const OrganizationsPage = lazy(() => import("./pages/OrganizationsPage").then((m) => ({ default: m.OrganizationsPage })));
const SLAManagementPage = lazy(() => import("./pages/SLAManagementPage").then((m) => ({ default: m.SLAManagementPage })));
const AuditLogsPage = lazy(() => import("./pages/AuditLogsPage").then((m) => ({ default: m.AuditLogsPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage").then((m) => ({ default: m.NotificationsPage })));
const ChangePasswordPage = lazy(() => import("./pages/ChangePasswordPage").then((m) => ({ default: m.ChangePasswordPage })));
const AdminConsole = lazy(() => import("./pages/AdminConsole").then((m) => ({ default: m.AdminConsole })));
const ClosedIncidentsPage = lazy(() => import("./pages/ClosedIncidents").then((m) => ({ default: m.ClosedIncidentsPage })));
const TotalIncidents = lazy(() => import("./pages/TotalIncidents").then((m) => ({ default: m.TotalIncidents })));
const ProblemManagerDashboard = lazy(() => import("./pages/ProblemManagerDashboard").then((m) => ({ default: m.ProblemManagerDashboard })));
const ProblemAgentDashboard = lazy(() => import("./pages/ProblemAgentDashboard").then((m) => ({ default: m.ProblemAgentDashboard })));
const ProblemManagement = lazy(() => import("./pages/ProblemManagement").then((m) => ({ default: m.ProblemManagement })));
const ProblemDetail = lazy(() => import("./pages/ProblemDetail").then((m) => ({ default: m.ProblemDetail })));
const InvestigationRequestsPage = lazy(() => import("./pages/problem/InvestigationRequestsPage").then((m) => ({ default: m.InvestigationRequestsPage })));
const KnownErrorDbPage = lazy(() => import("./pages/problem/KnownErrorDbPage").then((m) => ({ default: m.KnownErrorDbPage })));
const KnownErrorDetailPage = lazy(() => import("./pages/problem/KnownErrorDetailPage").then((m) => ({ default: m.KnownErrorDetailPage })));
const FixVerificationPage = lazy(() => import("./pages/problem/FixVerificationPage").then((m) => ({ default: m.FixVerificationPage })));
const RelatedIncidentsPage = lazy(() => import("./pages/problem/RelatedIncidentsPage").then((m) => ({ default: m.RelatedIncidentsPage })));
const ProblemSLAPage = lazy(() => import("./pages/problem/ProblemSLAPage").then((m) => ({ default: m.ProblemSLAPage })));
const ProblemReportsPage = lazy(() => import("./pages/problem/ProblemReportsPage").then((m) => ({ default: m.ProblemReportsPage })));
const WorkaroundManagementPage = lazy(() => import("./pages/problem/WorkaroundManagementPage").then((m) => ({ default: m.WorkaroundManagementPage })));
const IncidentKEDBSearchPage = lazy(() => import("./pages/IncidentKEDBSearchPage").then((m) => ({ default: m.IncidentKEDBSearchPage })));
const CustomersPage = lazy(() => import("./pages/CustomersPage").then((m) => ({ default: m.CustomersPage })));
const ContractsPage = lazy(() => import("./pages/ContractsPage").then((m) => ({ default: m.ContractsPage })));
const PlatformDashboard = lazy(() => import("./pages/PlatformDashboard").then((m) => ({ default: m.PlatformDashboard })));
const ActivateAccountPage = lazy(() => import("./pages/ActivateAccountPage").then((m) => ({ default: m.ActivateAccountPage })));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage").then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage })));
const IntegrationsPage = lazy(() => import("./pages/IntegrationsPage").then((m) => ({ default: m.IntegrationsPage })));

function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[400px] w-full">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#1B45A8] border-t-transparent" />
        <span className="text-xs font-semibold text-slate-500">Loading module...</span>
      </div>
    </div>
  );
}

function App() {
  useEffect(() => {
    // Universal prevention: Mouse wheel / trackpad scrolling over number inputs should not alter numbers
    const handleWheel = (e: WheelEvent) => {
      const activeEl = document.activeElement;
      const target = e.target as HTMLElement;
      if (
        (target && target.tagName === "INPUT" && (target as HTMLInputElement).type === "number") ||
        (activeEl && activeEl.tagName === "INPUT" && (activeEl as HTMLInputElement).type === "number")
      ) {
        if (target && target.tagName === "INPUT") {
          (target as HTMLElement).blur();
        }
      }
    };
    window.addEventListener("wheel", handleWheel, { passive: true });
    return () => window.removeEventListener("wheel", handleWheel);
  }, []);
  return (
    <ErrorBoundary>
      <Router>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            {/* Public Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/auth/sso" element={<LoginPage />} />
            <Route path="/sso" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/change-password" element={<ChangePasswordPage />} />
            <Route path="/activate" element={<ActivateAccountPage />} />

            {/* Customer-Scoped Public Routes */}
            <Route path="/:customerSlug/login" element={<LoginPage />} />
            <Route path="/:customerSlug/auth/sso" element={<LoginPage />} />
            <Route path="/:customerSlug/sso" element={<LoginPage />} />
            <Route path="/:customerSlug/activate" element={<ActivateAccountPage />} />

            {/* Protected Routes — must be logged in */}
            <Route element={<ProtectedRoute />}>
              {/* Default / MSP Base Routes */}
              <Route path="/" element={<MainLayout />}>
                {/* Common Routes available to authenticated users */}
                <Route index element={<Dashboard />} />
                <Route path="dashboard" element={<Dashboard />} />
                <Route path="incidents" element={<IncidentManagement />} />
                <Route path="total-incidents" element={<TotalIncidents />} />
                <Route path="my-tickets" element={<IncidentManagement />} />
                <Route path="incidents/:id" element={<IncidentDetail />} />
                <Route path="incidents/kedb" element={<IncidentKEDBSearchPage />} />
                <Route path="incidents/kedb-search" element={<IncidentKEDBSearchPage />} />

                {/* Problem Management Dedicated Suite Routes */}
                <Route path="problem-manager/dashboard" element={<ProblemManagerDashboard />} />
                <Route path="problem-agent/dashboard" element={<ProblemAgentDashboard />} />
                <Route path="problems" element={<ProblemManagement />} />
                <Route path="problems/closed" element={<ProblemManagement defaultView="closed" />} />
                <Route path="closed-problems" element={<ProblemManagement defaultView="closed" />} />
                <Route path="problems/requests" element={<InvestigationRequestsPage />} />
                <Route path="problems/pir" element={<InvestigationRequestsPage />} />
                <Route path="problems/investigation" element={<Navigate to="/problems" replace />} />
                <Route path="problems/workarounds" element={<WorkaroundManagementPage />} />
                <Route path="problems/known-errors" element={<KnownErrorDbPage />} />
                <Route path="problems/known-errors/:id" element={<KnownErrorDetailPage />} />
                <Route path="kedb/:id" element={<KnownErrorDetailPage />} />
                <Route path="problems/fixes" element={<FixVerificationPage />} />
                <Route path="problems/related-incidents" element={<RelatedIncidentsPage />} />
                <Route path="problems/:id" element={<ProblemDetail />} />
                <Route path="problem-sla" element={<ProblemSLAPage />} />
                <Route path="problem-reports" element={<ProblemReportsPage />} />
                <Route path="knowledge" element={<KnowledgeBase />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="customers" element={<CustomersPage />} />
                <Route path="contracts" element={<ContractsPage />} />
                <Route path="platform" element={<Navigate to="/dashboard" replace />} />
                <Route path="customer" element={<Dashboard />} />
                <Route path="portal" element={<Dashboard />} />

                {/* Redirects for removed modules */}
                <Route path="service-requests" element={<Navigate to="/incidents" replace />} />
                <Route path="service-catalog" element={<Navigate to="/incidents" replace />} />
                <Route path="knowledge-base" element={<Navigate to="/knowledge" replace />} />

                {/* Closed Incidents */}
                <Route path="closed-incidents" element={<ClosedIncidentsPage />} />

                {/* Support Queue Routes */}
                <Route element={<RoleRoute roles={["admin", "msp_admin", "l1_agent", "agent", "l2_engineer", "l3_engineer", "manager", "customer_agent"]} />}>
                  <Route path="my-queue" element={<MyQueue />} />
                  <Route path="available-queue" element={<AvailableQueue />} />
                  <Route path="team-queue" element={<TeamQueue />} />
                  <Route path="work-queue" element={<TeamQueue />} />
                  <Route path="escalated-incidents" element={<Navigate to="/incidents" replace />} />
                </Route>

                {/* Reports Route */}
                <Route path="reports" element={<ReportsPage />} />

                {/* Admin & Manager Restricted Routes */}
                <Route element={<RoleRoute roles={["admin", "msp_admin", "customer_admin", "manager", "problem_manager"]} />}>
                  <Route path="sla" element={<SLAManagementPage />} />
                  <Route path="admin-console" element={<AdminConsole />} />
                  <Route path="integrations" element={<IntegrationsPage />} />
                  <Route path="users" element={<UserManagementPage />} />
                  <Route path="assignment-groups" element={<AssignmentGroups />} />
                  <Route path="queue-management" element={<AssignmentGroups />} />
                  <Route path="organizations" element={<OrganizationsPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
                </Route>
              </Route>

              {/* ── /:customerSlug — Customer portal on MSP domain ── */}
              <Route path="/:customerSlug" element={<MainLayout />}>
                <Route index element={<Dashboard />} />
                <Route path="dashboard" element={<Dashboard />} />
                <Route path="incidents" element={<IncidentManagement />} />
                <Route path="total-incidents" element={<TotalIncidents />} />
                <Route path="my-tickets" element={<IncidentManagement />} />
                <Route path="incidents/:id" element={<IncidentDetail />} />
                <Route path="incidents/kedb" element={<IncidentKEDBSearchPage />} />
                <Route path="incidents/kedb-search" element={<IncidentKEDBSearchPage />} />

                {/* Problem Management Dedicated Suite Routes */}
                <Route path="problem-manager/dashboard" element={<ProblemManagerDashboard />} />
                <Route path="problem-agent/dashboard" element={<ProblemAgentDashboard />} />
                <Route path="problems" element={<ProblemManagement />} />
                <Route path="problems/closed" element={<ProblemManagement defaultView="closed" />} />
                <Route path="closed-problems" element={<ProblemManagement defaultView="closed" />} />
                <Route path="problems/requests" element={<InvestigationRequestsPage />} />
                <Route path="problems/pir" element={<InvestigationRequestsPage />} />
                <Route path="problems/investigation" element={<Navigate to="/problems" replace />} />
                <Route path="problems/workarounds" element={<WorkaroundManagementPage />} />
                <Route path="problems/known-errors" element={<KnownErrorDbPage />} />
                <Route path="problems/known-errors/:id" element={<KnownErrorDetailPage />} />
                <Route path="kedb/:id" element={<KnownErrorDetailPage />} />
                <Route path="problems/fixes" element={<FixVerificationPage />} />
                <Route path="problems/related-incidents" element={<RelatedIncidentsPage />} />
                <Route path="problems/:id" element={<ProblemDetail />} />
                <Route path="problem-sla" element={<ProblemSLAPage />} />
                <Route path="problem-reports" element={<ProblemReportsPage />} />
                <Route path="knowledge" element={<KnowledgeBase />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="closed-incidents" element={<ClosedIncidentsPage />} />

                <Route element={<RoleRoute roles={["admin", "msp_admin", "l1_agent", "agent", "l2_engineer", "l3_engineer", "manager", "customer_agent"]} />}>
                  <Route path="my-queue" element={<MyQueue />} />
                  <Route path="available-queue" element={<AvailableQueue />} />
                  <Route path="team-queue" element={<TeamQueue />} />
                  <Route path="work-queue" element={<TeamQueue />} />
                </Route>

                {/* Reports Route */}
                <Route path="reports" element={<ReportsPage />} />

                <Route element={<RoleRoute roles={["admin", "msp_admin", "customer_admin", "manager", "problem_manager"]} />}>
                  <Route path="customers" element={<CustomersPage />} />
                  <Route path="contracts" element={<ContractsPage />} />
                  <Route path="sla" element={<SLAManagementPage />} />
                  <Route path="admin-console" element={<AdminConsole />} />
                  <Route path="integrations" element={<IntegrationsPage />} />
                  <Route path="users" element={<UserManagementPage />} />
                  <Route path="assignment-groups" element={<AssignmentGroups />} />
                  <Route path="organizations" element={<OrganizationsPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
                </Route>
              </Route>

              {/* ── /:mspSlug/:customerSlug — Customer portal on local dev ── */}
              <Route path="/:mspSlug/:customerSlug" element={<MainLayout />}>
                <Route index element={<Dashboard />} />
                <Route path="dashboard" element={<Dashboard />} />
                <Route path="incidents" element={<IncidentManagement />} />
                <Route path="total-incidents" element={<TotalIncidents />} />
                <Route path="my-tickets" element={<IncidentManagement />} />
                <Route path="incidents/:id" element={<IncidentDetail />} />
                <Route path="incidents/kedb" element={<IncidentKEDBSearchPage />} />
                <Route path="incidents/kedb-search" element={<IncidentKEDBSearchPage />} />

                {/* Problem Management Dedicated Suite Routes */}
                <Route path="problem-manager/dashboard" element={<ProblemManagerDashboard />} />
                <Route path="problem-agent/dashboard" element={<ProblemAgentDashboard />} />
                <Route path="problems" element={<ProblemManagement />} />
                <Route path="problems/closed" element={<ProblemManagement defaultView="closed" />} />
                <Route path="closed-problems" element={<ProblemManagement defaultView="closed" />} />
                <Route path="problems/requests" element={<InvestigationRequestsPage />} />
                <Route path="problems/pir" element={<InvestigationRequestsPage />} />
                <Route path="problems/investigation" element={<Navigate to="/problems" replace />} />
                <Route path="problems/workarounds" element={<WorkaroundManagementPage />} />
                <Route path="problems/known-errors" element={<KnownErrorDbPage />} />
                <Route path="problems/known-errors/:id" element={<KnownErrorDetailPage />} />
                <Route path="kedb/:id" element={<KnownErrorDetailPage />} />
                <Route path="problems/fixes" element={<FixVerificationPage />} />
                <Route path="problems/related-incidents" element={<RelatedIncidentsPage />} />
                <Route path="problems/:id" element={<ProblemDetail />} />
                <Route path="problem-sla" element={<ProblemSLAPage />} />
                <Route path="problem-reports" element={<ProblemReportsPage />} />
                <Route path="knowledge" element={<KnowledgeBase />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="closed-incidents" element={<ClosedIncidentsPage />} />

                <Route element={<RoleRoute roles={["admin", "msp_admin", "l1_agent", "agent", "l2_engineer", "l3_engineer", "manager", "customer_agent"]} />}>
                  <Route path="my-queue" element={<MyQueue />} />
                  <Route path="available-queue" element={<AvailableQueue />} />
                  <Route path="team-queue" element={<TeamQueue />} />
                  <Route path="work-queue" element={<TeamQueue />} />
                </Route>

                {/* Reports Route */}
                <Route path="reports" element={<ReportsPage />} />

                <Route element={<RoleRoute roles={["admin", "msp_admin", "customer_admin", "manager", "problem_manager"]} />}>
                  <Route path="customers" element={<CustomersPage />} />
                  <Route path="contracts" element={<ContractsPage />} />
                  <Route path="sla" element={<SLAManagementPage />} />
                  <Route path="admin-console" element={<AdminConsole />} />
                  <Route path="integrations" element={<IntegrationsPage />} />
                  <Route path="users" element={<UserManagementPage />} />
                  <Route path="assignment-groups" element={<AssignmentGroups />} />
                  <Route path="organizations" element={<OrganizationsPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
                </Route>
              </Route>

            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Router>
    </ErrorBoundary>
  );
}

export default App;
