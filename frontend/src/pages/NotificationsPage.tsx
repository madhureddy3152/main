import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuthStore } from "../store/authStore";
import { useNotifications, useMarkNotificationRead, useMarkAllNotificationsRead, useClearAllNotifications } from "../hooks/useNotifications";
import { Bell, CheckCircle2, MessageSquare, Clock, ShieldAlert, CheckCheck, Check, ArrowRight, AlertTriangle, RefreshCw, UserCheck, Inbox } from "lucide-react";
import { formatIST } from "../utils/dateUtils";
import { PaginationControl } from "../components/PaginationControl";

export function NotificationsPage() {
  const navigate = useNavigate();
  const { customerSlug } = useParams<{ customerSlug?: string }>();
  const currentUser = useAuthStore((s) => s.user);
  const effectiveCustSlug = (customerSlug || currentUser?.customer_slug || (currentUser?.customer_code ? currentUser.customer_code.toLowerCase() : "") || "").trim();
  const [filterTab, setFilterTab] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  
  const { data: allNotifications, isLoading, isError: isNotifError } = useNotifications();
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();
  const clearAll = useClearAllNotifications();

  const unreadCount = allNotifications?.filter((n) => !n.is_read).length || 0;

  const displayNotifications = (allNotifications || []).filter((item) => {
    if (filterTab === "unread") return !item.is_read;
    return true;
  });

  const totalCount = displayNotifications.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const paginatedNotifications = displayNotifications.slice((page - 1) * pageSize, page * pageSize);

  const getNotificationBadgeAndIcon = (type?: string, title?: string) => {
    const t = (type || title || "").toLowerCase();

    if (t.includes("sla") || t.includes("breach") || t.includes("p1") || t.includes("major") || t.includes("critical")) {
      return {
        icon: <AlertTriangle className="h-5 w-5 text-red-600" />,
        bg: "bg-red-50 text-red-700 border-red-200",
        label: type || "SLA BREACH / P1"
      };
    }
    if (t.includes("resolved") || t.includes("closed")) {
      return {
        icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
        bg: "bg-emerald-50 text-emerald-700 border-emerald-200",
        label: type || "RESOLVED"
      };
    }
    if (t.includes("reopened")) {
      return {
        icon: <RefreshCw className="h-5 w-5 text-[#1B45A8]" />,
        bg: "bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]",
        label: type || "REOPENED"
      };
    }
    if (t.includes("assigned") || t.includes("transferred") || t.includes("in_progress")) {
      return {
        icon: <UserCheck className="h-5 w-5 text-blue-600" />,
        bg: "bg-blue-50 text-blue-700 border-blue-200",
        label: type || "ASSIGNED"
      };
    }
    if (t.includes("comment") || t.includes("info_requested")) {
      return {
        icon: <MessageSquare className="h-5 w-5 text-[#1B45A8]" />,
        bg: "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]",
        label: type || "UPDATE"
      };
    }
    return {
      icon: <Bell className="h-5 w-5 text-brand-600" />,
      bg: "bg-slate-50 text-slate-700 border-slate-200",
      label: type || "ALERT"
    };
  };

  const hasInAppNotifications = allNotifications && allNotifications.length > 0;

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px] flex items-center gap-2">
            <Bell className="h-6 w-6 text-brand-600" /> Notifications & System Alerts ({totalCount})
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1">
            Real-time ServiceNow-style role-based alerts, incident activity, and audit logs.
          </p>
        </div>

        {hasInAppNotifications && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => clearAll.mutate()}
              disabled={clearAll.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-50 border border-rose-200 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer"
            >
              Clear All
            </button>
          </div>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center justify-between gap-4 bg-slate-100/80 p-1.5 rounded-lg border border-slate-200/80 w-fit">
        <button
          type="button"
          onClick={() => {
            setFilterTab("all");
            setPage(1);
          }}
          className={`px-4 py-2 text-xs font-bold rounded-lg transition cursor-pointer ${
            filterTab === "all"
              ? "bg-[#1B45A8] text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          All Activity ({allNotifications?.length || 0})
        </button>
        <button
          type="button"
          onClick={() => {
            setFilterTab("unread");
            setPage(1);
          }}
          className={`px-4 py-2 text-xs font-bold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
            filterTab === "unread"
              ? "bg-[#1B45A8] text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <span>Unread Alerts</span>
          {unreadCount > 0 && (
            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
              filterTab === "unread" ? "bg-white text-brand-600" : "bg-brand-600 text-white"
            }`}>
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      {/* Notifications List */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden divide-y divide-gray-100">
        {isLoading ? (
          <div className="p-12 text-center text-sm text-gray-500">
            <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-solid border-brand-600 border-r-transparent mb-2" />
            <p>Loading notifications...</p>
          </div>
        ) : isNotifError ? (
          <div className="p-12 text-center text-sm text-red-500 font-medium">
            <ShieldAlert className="h-8 w-8 mx-auto mb-2 text-red-500" />
            Failed to load notifications.
          </div>
        ) : hasInAppNotifications ? (
          paginatedNotifications.length === 0 ? (
            <div className="p-12 text-center text-sm text-gray-500">
              <Inbox className="h-10 w-10 text-gray-300 mx-auto mb-2" />
              <p className="font-semibold text-gray-700">No unread notifications.</p>
              <p className="text-xs text-gray-400 mt-1">You're all caught up! Switch to 'All Activity' to see history.</p>
            </div>
          ) : (
            paginatedNotifications.map((item) => {
              const badge = getNotificationBadgeAndIcon(item.notification_type, item.title);

              return (
                <div
                  key={item.id}
                  className={`p-5 flex items-start gap-4 transition ${
                    !item.is_read ? "bg-brand-50/20 hover:bg-brand-50/30" : "hover:bg-gray-50/80"
                  }`}
                >
                  <div className="shrink-0 mt-0.5">
                    {badge.icon}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-[10px] font-extrabold border ${badge.bg}`}>
                          {badge.label}
                        </span>
                        <h4 className="font-bold text-gray-900 text-sm">{item.title}</h4>
                        {!item.is_read && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                            • UNREAD
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-gray-400 flex items-center gap-1 shrink-0 ml-auto">
                        <Clock className="h-3.5 w-3.5" />
                        {formatIST(item.created_at)}
                      </span>
                    </div>

                    <p className="text-xs text-gray-700 font-medium mt-1.5 leading-relaxed">{item.message}</p>

                    <div className="mt-3 flex items-center gap-3">
                      {item.ticket_id && (
                        <button
                          onClick={() => {
                            if (!item.is_read) markRead.mutate(item.id);
                            const basePath = effectiveCustSlug ? `/${effectiveCustSlug}` : "";
                            navigate(`${basePath}/incidents/${item.ticket_id}`);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 hover:text-brand-800 transition"
                        >
                          View Incident Details <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {!item.is_read && (
                        <button
                          onClick={() => markRead.mutate(item.id)}
                          className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-700 transition ml-auto"
                        >
                          <Check className="h-3.5 w-3.5 text-emerald-600" /> Mark as Read
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )
        ) : (
          <div className="p-12 text-center text-sm text-gray-500">
            <Bell className="h-10 w-10 text-gray-300 mx-auto mb-2" />
            <p className="font-semibold text-gray-700">No notifications found.</p>
            <p className="text-xs text-gray-400 mt-1">You're all caught up! System alerts and incident updates will appear here in real time.</p>
          </div>
        )}

        {/* Pagination Control Footer */}
        {hasInAppNotifications && totalCount > 0 && (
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
              itemLabel="notifications"
            />
          </div>
        )}
      </div>
    </div>
  );
}
