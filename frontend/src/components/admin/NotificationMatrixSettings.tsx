import React, { useState, useEffect } from "react";
import { useNotificationMatrix, useUpdateNotificationMatrix } from "../../hooks/useNotifications";
import { Mail, Bell, Shield, Save, CheckCircle, Info, RefreshCw, Users, UserCheck, UserCog, UserCheck as AdminIcon } from "lucide-react";

interface MatrixEventDefinition {
  event_type: string;
  label: string;
  recipient: string;
  description: string;
  defaultEmail: boolean;
  defaultInApp: boolean;
  isMandatory?: boolean;
}

const ROLE_EVENT_DEFINITIONS: Record<string, { roleName: string; icon: React.ReactNode; color: string; events: MatrixEventDefinition[] }> = {
  requester: {
    roleName: "End User / Requester",
    icon: <Users className="w-5 h-5 text-blue-600" />,
    color: "blue",
    events: [
      {
        event_type: "INCIDENT_CREATED",
        label: "Incident Created",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Instant confirmation notice sent upon incident submission.",
        defaultEmail: true,
        defaultInApp: true,
        isMandatory: true,
      },
      {
        event_type: "INCIDENT_ASSIGNED",
        label: "Incident Assigned",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Alerts requester when an engineer or team is assigned to their ticket.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "FIRST_RESPONSE",
        label: "Response / First Response Met",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Notifies requester when initial technical review begins or response SLA is met.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "PUBLIC_COMMENT_ADDED",
        label: "Comment Added",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Dispatched when an engineer or agent posts a comment or update.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "COMMENT_WITH_ATTACHMENTS",
        label: "Comment and Attachments",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Notifies requester when files, logs, or attachments are added to comments.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "ON_HOLD",
        label: "Incident On Hold",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Notifies requester when incident is placed on hold with hold reason.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "PENDING_CUSTOMER",
        label: "Information Requested",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Alerts requester when additional information or action is needed from them.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "INCIDENT_RESOLVED",
        label: "Incident Resolved",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Resolution notification containing resolution summary and notes.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "INCIDENT_CLOSED",
        label: "Incident Closed",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Final closure notice after the incident is confirmed closed.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "INCIDENT_REOPENED",
        label: "Incident Reopened",
        recipient: "Requester Email (ticket.requester.email)",
        description: "Confirms incident was reopened back into active support queue.",
        defaultEmail: true,
        defaultInApp: true,
      },
    ],
  },
  agent: {
    roleName: "Support Agent",
    icon: <UserCheck className="w-5 h-5 text-[#1B45A8]" />,
    color: "brand",
    events: [
      {
        event_type: "INCIDENT_ASSIGNED",
        label: "New Incident Assigned",
        recipient: "Assigned Agent Email (ticket.assigned_to.email)",
        description: "Direct assignment notification with incident details & SLA targets.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "REASSIGNMENT",
        label: "Incident Reassigned",
        recipient: "Newly Assigned Agent Email",
        description: "Notification sent to technician when incident is re-routed.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "CUSTOMER_REPLIED",
        label: "Customer / Requester Replied",
        recipient: "Assigned Agent Email (ticket.assigned_to.email)",
        description: "Alerts assigned engineer when customer posts a new response.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "INCIDENT_ESCALATED",
        label: "Incident Escalated / SLA Warning",
        recipient: "Assigned Agent Email & Escalation Engineers",
        description: "Urgent warning when incident reaches SLA threshold or escalates.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "USER_MENTIONED",
        label: "Mentioned in Internal Note (@mention)",
        recipient: "Tagged User Email (@mentioned_user.email)",
        description: "Targeted alert when a colleague tags @agent in work notes.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "INCIDENT_REOPENED",
        label: "Incident Reopened by Customer",
        recipient: "Assigned Agent Email (ticket.assigned_to.email)",
        description: "Re-activates agent workspace alert when customer reopens incident.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "TICKET_UNASSIGNED",
        label: "Incident Unassigned / Removed",
        recipient: "Previously Assigned Agent Email / Team Queue",
        description: "Alert when incident is unassigned or moved back to queue.",
        defaultEmail: false,
        defaultInApp: true,
      },
    ],
  },
  manager: {
    roleName: "Manager / Team Lead",
    icon: <UserCog className="w-5 h-5 text-[#1B45A8]" />,
    color: "blue",
    events: [
      {
        event_type: "SLA_BREACHED",
        label: "SLA Breached / Impending Breach",
        recipient: "Assignment Group Manager(s) & Supervisor",
        description: "High-priority supervisor escalation for SLA breach mitigation.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "SLA_WARNING",
        label: "SLA Warning Threshold (80%/90%)",
        recipient: "Assignment Group Manager(s) Email",
        description: "Early warning notification before SLA target expires.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "UNASSIGNED_THRESHOLD_EXCEEDED",
        label: "Incident Unassigned > X Hours",
        recipient: "Assignment Group Manager(s) Email",
        description: "Queue bottleneck warning for unassigned idle incidents.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "NEGATIVE_CSAT_RECEIVED",
        label: "Negative CSAT Rating Received",
        recipient: "Assignment Group Manager(s) & Desk Lead",
        description: "Immediate alert when customer leaves a 1-2 star CSAT rating.",
        defaultEmail: true,
        defaultInApp: true,
      },
    ],
  },
  admin: {
    roleName: "System Administrator",
    icon: <AdminIcon className="w-5 h-5 text-emerald-600" />,
    color: "emerald",
    events: [
      {
        event_type: "SYSTEM_HEALTH_ALERT",
        label: "System Errors (Email piping, integrations)",
        recipient: "Platform & System Admins (is_superuser / role='admin')",
        description: "Critical system health alerts for email piping or SMTP failures.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "AGENT_ADDED",
        label: "New Agent / Account Added",
        recipient: "Platform Admins & Onboarded User",
        description: "Governance notice when new agents/admins are provisioned.",
        defaultEmail: true,
        defaultInApp: true,
      },
      {
        event_type: "AUTOMATION_FAILURE",
        label: "Automation / Trigger Rule Failures",
        recipient: "Platform & System Admins Email",
        description: "Workflow execution error notices for triggers & business rules.",
        defaultEmail: true,
        defaultInApp: true,
      },
    ],
  },
};

export const NotificationMatrixSettings: React.FC = () => {
  const { data: serverMatrix, isLoading, isError, refetch } = useNotificationMatrix();
  const updateMatrixMutation = useUpdateNotificationMatrix();

  const [matrixState, setMatrixState] = useState<Record<string, Record<string, { email: boolean; inApp: boolean }>>>({});
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    // Build local state from server matrix or fallback defaults
    const state: Record<string, Record<string, { email: boolean; inApp: boolean }>> = {};

    Object.entries(ROLE_EVENT_DEFINITIONS).forEach(([roleKey, roleDef]) => {
      state[roleKey] = {};
      roleDef.events.forEach((evt) => {
        const match = serverMatrix?.find((item) => item.role === roleKey && item.event_type === evt.event_type);
        state[roleKey][evt.event_type] = {
          email: match ? match.email_enabled : evt.defaultEmail,
          inApp: match ? match.in_app_enabled : evt.defaultInApp,
        };
      });
    });

    setMatrixState(state);
  }, [serverMatrix]);

  const handleToggle = (role: string, eventType: string, channel: "email" | "inApp") => {
    setMatrixState((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        [eventType]: {
          ...prev[role]?.[eventType],
          [channel]: !prev[role]?.[eventType]?.[channel],
        },
      },
    }));
    setSaveSuccess(false);
  };

  const handleSave = async () => {
    const payload: Array<{ role: "requester" | "agent" | "manager" | "admin"; event_type: string; email_enabled: boolean; in_app_enabled: boolean }> = [];

    Object.entries(matrixState).forEach(([roleKey, events]) => {
      Object.entries(events).forEach(([eventType, state]) => {
        payload.push({
          role: roleKey as any,
          event_type: eventType,
          email_enabled: state.email,
          in_app_enabled: state.inApp,
        });
      });
    });

    try {
      await updateMatrixMutation.mutateAsync(payload);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err) {
      console.error("Failed to update matrix:", err);
    }
  };

  if (isLoading) {
    return (
      <div className="p-8 text-center bg-white rounded-lg border border-slate-200">
        <RefreshCw className="w-6 h-6 animate-spin text-[#1B45A8] mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-600">Loading Notification Matrix configuration...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-6 bg-red-50 rounded-lg border border-red-200 text-red-700">
        <p className="font-semibold text-sm">Failed to load Notification Matrix</p>
        <button onClick={() => refetch()} className="mt-2 text-xs font-bold text-red-700 underline">
          Retry Loading
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner Header */}
      <div className="bg-[#102C69] p-6 rounded-lg text-white shadow-lg border border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Shield className="w-5 h-5 text-[#99D7F4]" />
              <h2 className="text-xl font-bold tracking-tight text-white">Incident Notification Email Matrix</h2>
            </div>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Role-scoped notification governance matrix. Configure precisely which email 📧 and in-app 🔔 dispatches trigger per role × event.
              End Users will <strong>never</strong> receive internal notes.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {saveSuccess && (
              <span className="flex items-center gap-1 text-xs font-semibold text-emerald-400 bg-emerald-950/80 border border-emerald-700 px-3 py-1.5 rounded-lg">
                <CheckCircle className="w-4 h-4 text-emerald-400" /> Matrix Saved Successfully!
              </span>
            )}
            <button
              onClick={handleSave}
              disabled={updateMatrixMutation.isPending}
              className="flex items-center gap-2 bg-[#1B45A8] hover:bg-[#153784] disabled:opacity-50 text-white text-xs font-bold px-4 py-2.5 rounded-lg shadow border border-[#153784] transition-all cursor-pointer"
            >
              {updateMatrixMutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Matrix Config
            </button>
          </div>
        </div>
      </div>

      {/* Role Grid Cards */}
      {Object.entries(ROLE_EVENT_DEFINITIONS).map(([roleKey, roleDef]) => (
        <div key={roleKey} className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          {/* Card Header */}
          <div className="bg-slate-50 border-b border-slate-200 px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-white border border-slate-200 rounded-lg shadow-xs">{roleDef.icon}</div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">{roleDef.roleName}</h3>
                <p className="text-[11px] text-slate-500">Configured notification rules & target email recipients</p>
              </div>
            </div>
            <div className="flex items-center gap-6 text-xs font-bold text-slate-600">
              <span className="flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-[#1B45A8]" /> Email 📧
              </span>
              <span className="flex items-center gap-1.5">
                <Bell className="w-4 h-4 text-[#1B45A8]" /> In-App 🔔
              </span>
            </div>
          </div>

          {/* Event Rows Table */}
          <div className="divide-y divide-slate-100">
            {roleDef.events.map((evt) => {
              const currentEmail = matrixState[roleKey]?.[evt.event_type]?.email ?? evt.defaultEmail;
              const currentInApp = matrixState[roleKey]?.[evt.event_type]?.inApp ?? evt.defaultInApp;

              return (
                <div key={evt.event_type} className="p-4 px-6 hover:bg-slate-50/80 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-xl">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-xs text-slate-900">{evt.label}</span>
                      {evt.isMandatory && (
                        <span className="text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-lg uppercase tracking-wider">
                          Mandatory Rule
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">{evt.description}</p>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#1B45A8] font-mono bg-[#EEF6FD] border border-[#CFE3F6] px-2 py-0.5 rounded-lg inline-block w-fit">
                      <Info className="w-3 h-3 shrink-0" /> Target: {evt.recipient}
                    </div>
                  </div>

                  {/* Channel Toggle Buttons */}
                  <div className="flex items-center gap-6 shrink-0">
                    {/* Email Toggle */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={evt.isMandatory}
                        onClick={() => handleToggle(roleKey, evt.event_type, "email")}
                        className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          currentEmail ? "bg-[#1B45A8]" : "bg-slate-200"
                        } ${evt.isMandatory ? "opacity-60 cursor-not-allowed" : ""}`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                            currentEmail ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>

                    {/* In-App Toggle */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggle(roleKey, evt.event_type, "inApp")}
                        className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          currentInApp ? "bg-[#1B45A8]" : "bg-slate-200"
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                            currentInApp ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};
