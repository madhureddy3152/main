import { useState, useMemo, useRef, useEffect } from "react";
import { 
  Bell, 
  User, 
  Power, 
  CheckCheck, 
  Clock, 
  CheckCircle2, 
  MessageSquare, 
  AlertTriangle, 
  ShieldAlert, 
  Activity,
  Search, 
  X, 
  Building2, 
  Layers, 
  Ticket, 
  ArrowRight,
  CornerDownLeft,
  Loader2
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useNavigate, useLocation } from "react-router-dom";
import { useNotifications, useMarkAllNotificationsRead, useMarkNotificationRead, useClearAllNotifications } from "../hooks/useNotifications";
import { useIncidents } from "../hooks/useIncidents";
import { formatISTShort, formatCreatedDate } from "../utils/dateUtils";
import { getUserTierInfo } from "../utils/roleUtils";
import type { AuthUser } from "../store/authStore";
import { useCustomerContextStore } from "../store/customerContextStore";
import { useCustomers, type CustomerDTO } from "../hooks/useCustomers";
import { useTenantStore } from "../store/tenantStore";
import { useQueryClient } from "@tanstack/react-query";

export function Header() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  // Search state
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [searchFilter, setSearchFilter] = useState<"all" | "incidents" | "customers">("all");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Notification state
  const [isNotifDropdownOpen, setIsNotifDropdownOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const { selectedCustomerId, selectedCustomerName, setSelectedCustomerId } = useCustomerContextStore();
  const { data: customers } = useCustomers();
  const tierInfo = getUserTierInfo(user);

  const hasItsmAccess = user?.has_itsm_access !== false;

  const activeCustomerName = useMemo(() => {
    if (user?.customer_name?.trim()) {
      return user.customer_name.trim();
    }
    if (user?.customer_id && customers) {
      const match = customers.find((c) => c.id === user.customer_id);
      if (match?.name?.trim()) return match.name.trim();
    }
    if (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal" && customers) {
      const match = customers.find((c) => c.id === selectedCustomerId);
      if (match?.name?.trim()) return match.name.trim();
    }
    if (selectedCustomerName?.trim() && selectedCustomerName !== "All Customers") {
      return selectedCustomerName.trim();
    }
    if (user?.organization_name?.trim()) {
      return user.organization_name.trim();
    }
    return "My Organization";
  }, [user, customers, selectedCustomerId, selectedCustomerName]);

  // Debounce search term by 200ms
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 200);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Query incident results (strictly when user types a search term)
  const isSearchActive = Boolean(debouncedSearch && debouncedSearch.trim().length >= 2 && searchFilter !== "customers");
  const { data: searchData, isLoading: isSearchLoading } = useIncidents(
    {
      search: isSearchActive ? debouncedSearch.trim() : undefined,
      page_size: 6,
    },
    {
      enabled: isSearchActive,
      refetchInterval: false,
    }
  );

  const incidentResults = useMemo(() => {
    if (!debouncedSearch || searchFilter === "customers") return [];
    return searchData?.items || [];
  }, [debouncedSearch, searchData, searchFilter]);

  // Search customers (only when searchFilter is 'all' or 'customers')
  const customerResults = useMemo(() => {
    if (!debouncedSearch || searchFilter === "incidents" || !customers) return [];
    const q = debouncedSearch.toLowerCase().trim();
    return customers.filter((c) => {
      const nameMatch = c.name?.toLowerCase().includes(q);
      const codeMatch = c.code?.toLowerCase().includes(q);
      const domainMatch = c.domain?.toLowerCase().includes(q);
      const emailMatch = c.contact_email?.toLowerCase().includes(q);
      return Boolean(nameMatch || codeMatch || domainMatch || emailMatch);
    }).slice(0, 6);
  }, [debouncedSearch, customers, searchFilter]);

  type SearchResultItem =
    | { type: "incident"; id: string; data: any }
    | { type: "customer"; id: string; data: CustomerDTO };

  const visibleItems = useMemo<SearchResultItem[]>(() => {
    const list: SearchResultItem[] = [];
    if (searchFilter === "all" || searchFilter === "incidents") {
      incidentResults.forEach((inc) => list.push({ type: "incident", id: inc.id, data: inc }));
    }
    return list;
  }, [searchFilter, incidentResults]);

  // Global keyboard shortcut for search (⌘K or Ctrl+K or /)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        if (searchTerm.trim()) setIsDropdownOpen(true);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [searchTerm]);

  // Notifications query
  const { data: notifications } = useNotifications();
  const markAllRead = useMarkAllNotificationsRead();
  const markRead = useMarkNotificationRead();
  const clearAll = useClearAllNotifications();
  const queryClient = useQueryClient();
  const prevNotifCountRef = useRef<number | null>(null);

  // Automatically refresh incidents and queues as soon as any new notification arrives
  useEffect(() => {
    if (notifications) {
      if (prevNotifCountRef.current !== null && notifications.length > prevNotifCountRef.current) {
        queryClient.invalidateQueries({ queryKey: ["incidents"] });
        queryClient.invalidateQueries({ queryKey: ["queues"] });
      }
      prevNotifCountRef.current = notifications.length;
    }
  }, [notifications, queryClient]);

  const unreadCount = useMemo(() => {
    return notifications?.filter((n) => !n.is_read).length || 0;
  }, [notifications]);

  // Reset dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setIsNotifDropdownOpen(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Reset dropdowns on route change
  useEffect(() => {
    setIsNotifDropdownOpen(false);
    setIsDropdownOpen(false);
  }, [location.pathname]);

  const getNotifIcon = (type?: string, title?: string) => {
    const t = (type || title || "").toLowerCase();
    if (t.includes("sla") || t.includes("breach") || t.includes("p1") || t.includes("major")) {
      return <AlertTriangle className="h-4 w-4 text-red-600" />;
    }
    if (t.includes("resolved") || t.includes("closed") || t.includes("accepted")) {
      return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
    }
    if (t.includes("assigned") || t.includes("transfer") || t.includes("reopened")) {
      return <MessageSquare className="h-4 w-4 text-blue-600" />;
    }
    return <Bell className="h-4 w-4 text-[#1B45A8]" />;
  };

  const handleLogout = () => {
    logout();
  };

  const getIncidentHref = (ticketId: string) => {
    const isCustomerUser = Boolean(user?.customer_id || user?.customer_slug);
    const customerSlug = isCustomerUser
      ? (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "") || useTenantStore.getState().customerSlug || "").trim()
      : "";
    if (customerSlug) return `/${customerSlug}/incidents/${ticketId}`;
    return `/incidents/${ticketId}`;
  };

  const handleSelectTicket = (ticketId: string) => {
    setIsDropdownOpen(false);
    setSearchTerm("");
    setSelectedIndex(-1);
    navigate(getIncidentHref(ticketId));
  };

  const handleSelectCustomer = (cust: CustomerDTO) => {
    setIsDropdownOpen(false);
    setSearchTerm("");
    setSelectedIndex(-1);
    setSelectedCustomerId(cust.id, cust.name);
    if (tierInfo.isAdmin || tierInfo.isCustomerAdmin || tierInfo.isManager || tierInfo.isMspUser) {
      navigate(`/customers?search=${encodeURIComponent(cust.name)}&id=${cust.id}`);
    } else {
      navigate(user?.customer_slug ? `/${user.customer_slug}/incidents` : "/incidents");
    }
  };

  const handleViewCustomerTickets = (cust: CustomerDTO, e: React.MouseEvent) => {
    e.stopPropagation();
    setIsDropdownOpen(false);
    setSearchTerm("");
    setSelectedIndex(-1);
    setSelectedCustomerId(cust.id, cust.name);
    navigate(`/incidents?customer_id=${cust.id}`);
  };

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
  };

  // Keyboard Navigation (Down Arrow, Up Arrow, Enter on selected, Escape)
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (selectedIndex >= 0 && visibleItems[selectedIndex]) {
        const selected = visibleItems[selectedIndex];
        if (selected.type === "incident") {
          handleSelectTicket(selected.id);
        } else {
          handleSelectCustomer(selected.data);
        }
      } else if (visibleItems.length > 0) {
        const first = visibleItems[0];
        if (first.type === "incident") {
          handleSelectTicket(first.id);
        } else {
          handleSelectCustomer(first.data);
        }
      }
      return;
    }

    if (!isDropdownOpen || visibleItems.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < visibleItems.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : visibleItems.length - 1));
    } else if (e.key === "Escape") {
      setIsDropdownOpen(false);
      setSelectedIndex(-1);
      searchInputRef.current?.blur();
    }
  };

  const getPriorityBadge = (priority: string) => {
    const p = (priority || "").toLowerCase();
    let display = priority || "P4";
    if (p.includes("p1") || p.includes("critical")) display = "P1";
    else if (p.includes("p2") || p.includes("high")) display = "P2";
    else if (p.includes("p3") || p.includes("medium") || p.includes("moderate")) display = "P3";
    else if (p.includes("p4") || p.includes("low")) display = "P4";
    return <span className="text-[10px] font-bold text-slate-900">{display}</span>;
  };

  const getStatusBadge = (status: string) => {
    const display = (status === "Open" || status === "open") ? "New" : status;
    return <span className="text-[10px] font-bold text-slate-900">{display}</span>;
  };

  return (
    <header className="flex h-[52px] items-center justify-between border-b border-[#E3EAF1] bg-white px-4.5 z-20 shrink-0 shadow-xs">
      {/* Search Bar Container & Fast Action */}
      <div className="flex items-center gap-3 flex-1 max-w-xl">
        <div className="flex-1 max-w-[420px] relative" ref={searchContainerRef}>
          <form onSubmit={handleSearchSubmit} className="relative w-full flex items-center">
            <Search className="absolute left-3 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setIsDropdownOpen(true);
                setSelectedIndex(-1);
              }}
              onFocus={() => {
                setIsDropdownOpen(true);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Search incidents..."
              className="w-full h-8 pl-8 pr-7 text-xs bg-[#F7FAFD] hover:bg-slate-100/80 focus:bg-white border border-[#E3EAF1] focus:border-[#1B45A8] rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B45A8]/15 transition"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm("");
                  setIsDropdownOpen(false);
                  setSelectedIndex(-1);
                }}
                className="absolute right-2 p-0.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer transition"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </form>

          {/* Real-time Search Dropdown Menu */}
          {isDropdownOpen && (
            <div className="absolute top-10 left-0 right-0 w-[420px] sm:w-[460px] bg-white border border-[#E3EAF1] rounded-lg shadow-2xl overflow-hidden z-50 animate-fade-in divide-y divide-slate-100">
              {/* Category Filter Options & Header */}
              <div className="p-2 px-3 bg-[#F7FAFD] flex items-center justify-between border-b border-slate-200/80">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => { setSearchFilter("all"); setSelectedIndex(-1); }}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                      searchFilter === "all"
                        ? "bg-[#1B45A8] text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                    }`}
                  >
                    All {debouncedSearch ? `(${incidentResults.length})` : ""}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSearchFilter("incidents"); setSelectedIndex(-1); }}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                      searchFilter === "incidents"
                        ? "bg-[#1B45A8] text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                    }`}
                  >
                    <Ticket className="h-3 w-3" />
                    Incidents {debouncedSearch ? `(${incidentResults.length})` : ""}
                  </button>
                </div>

                <span className="text-[9.5px] text-slate-400 font-semibold flex items-center gap-1">
                  <span>Open:</span>
                  <kbd className="font-mono bg-white border border-slate-200 px-1 py-0.2 rounded text-[9px]">↵</kbd>
                </span>
              </div>

              {/* Body */}
              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                {!searchTerm.trim() ? (
                  <div className="p-4 py-5 text-center text-xs text-slate-500">
                    <div className="flex items-center justify-center gap-2 mb-2">
                      <Ticket className="h-4 w-4 text-[#1B45A8]" />
                    </div>
                    <p className="font-bold text-slate-700">Search Incidents</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Type ticket # (e.g. INC-1001) or incident title
                    </p>
                  </div>
                ) : isSearchLoading ? (
                  <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-[#1B45A8]" />
                    <span>Searching records...</span>
                  </div>
                ) : visibleItems.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    <Ticket className="h-7 w-7 text-slate-300 mx-auto mb-1.5" />
                    <p className="font-bold text-slate-700">
                      No matching incidents found
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Try a different keyword</p>
                  </div>
                ) : (
                  <div>
                    {/* Incidents Section */}
                    {incidentResults.length > 0 && (searchFilter === "all" || searchFilter === "incidents") && (
                      <div>
                        {searchFilter === "all" && (
                          <div className="px-3.5 py-1.5 bg-slate-50/90 border-b border-slate-100 flex items-center justify-between">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#1B45A8] flex items-center gap-1.5">
                              <Ticket className="h-3 w-3" /> Incidents ({incidentResults.length})
                            </span>
                          </div>
                        )}
                        <div className="divide-y divide-slate-100">
                          {incidentResults.map((item) => {
                            const globalIndex = visibleItems.findIndex(v => v.type === "incident" && v.id === item.id);
                            const isSelected = selectedIndex === globalIndex;
                            return (
                              <div
                                key={`inc-${item.id}`}
                                onClick={() => handleSelectTicket(item.id)}
                                className={`p-2.5 px-3.5 flex items-start gap-2.5 cursor-pointer transition ${
                                  isSelected ? "bg-[#EEF6FD] border-l-3 border-l-[#1B45A8]" : "hover:bg-slate-50"
                                }`}
                              >
                                <Ticket className="h-3.5 w-3.5 text-[#1B45A8] shrink-0 mt-0.5" />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono font-extrabold text-xs text-slate-900">
                                      {item.ticket_number}
                                    </span>
                                    {getPriorityBadge(item.priority)}
                                    {getStatusBadge(item.status)}
                                    {item.customer_name && (
                                      <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200 truncate max-w-[130px]">
                                        {item.customer_name}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs font-semibold text-slate-800 truncate mt-0.5">
                                    {item.title}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Header Actions */}
      <div className="flex items-center gap-2">

        {/* Notification Bell Dropdown */}
        <div ref={notifRef} className="relative">
          <button 
            onClick={() => setIsNotifDropdownOpen(!isNotifDropdownOpen)}
            title="Notifications"
            className="relative p-1.5 text-slate-600 hover:text-[#1B45A8] transition-colors cursor-pointer rounded-full hover:bg-slate-100 group"
          >
            <Bell className="h-4.5 w-4.5 text-slate-600 group-hover:scale-105 transition-transform" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 flex min-w-[17px] h-[17px] px-1 items-center justify-center rounded-full bg-red-600 text-[9.5px] font-extrabold text-white leading-none shadow-xs">
                {unreadCount > 999 ? "999+" : unreadCount}
              </span>
            )}
          </button>

          {isNotifDropdownOpen && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-lg bg-white shadow-2xl border border-[#E3EAF1] overflow-hidden z-50 animate-fade-in divide-y divide-slate-100">
              <div className="p-3 px-4 bg-[#F7FAFD] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-xs text-slate-800">Notifications</span>
                  {unreadCount > 0 && (
                    <span className="bg-[#EEF6FD] text-[#1B45A8] text-[9.5px] font-extrabold px-1.5 py-0.2 rounded-lg">
                      {unreadCount} UNREAD
                    </span>
                  )}
                </div>
                {notifications && notifications.length > 0 && (
                  <button
                    onClick={() => clearAll.mutate()}
                    disabled={clearAll.isPending}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-800 transition disabled:opacity-50 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {!notifications || notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    <Bell className="h-6 w-6 text-slate-300 mx-auto mb-1.5" />
                    No recent notifications.
                  </div>
                ) : (
                  notifications.slice(0, 8).map((item) => (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (!item.is_read) markRead.mutate(item.id);
                        setIsNotifDropdownOpen(false);
                        if (item.ticket_id) {
                           navigate(getIncidentHref(item.ticket_id));
                        } else {
                          navigate("/notifications");
                        }
                      }}
                      className={`p-3 px-4 flex items-start gap-2.5 cursor-pointer transition ${
                        !item.is_read ? "bg-[#EEF6FD] hover:bg-[#EEF6FD]/80 border-l-3 border-l-[#1B45A8]" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="shrink-0 mt-0.5">
                        {getNotifIcon(item.notification_type, item.title)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900 break-words leading-snug">
                            {item.title}
                          </p>
                          {!item.is_read && (
                            <span className="h-1.5 w-1.5 rounded-full bg-[#1B45A8] shrink-0 mt-1" />
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 font-medium whitespace-pre-line break-words mt-0.5 leading-snug">
                          {item.message}
                        </p>
                        <div className="flex items-center justify-between text-[9.5px] text-slate-400 font-medium mt-1">
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatISTShort(item.created_at)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div
                onClick={() => navigate("/notifications")}
                className="p-2.5 bg-[#F7FAFD] hover:bg-[#EEF6FD] cursor-pointer text-center text-xs font-bold text-[#1B45A8] transition flex items-center justify-center gap-1"
              >
                View all notifications &rarr;
              </div>
            </div>
          )}
        </div>

        {/* Sign Out Button */}
        <button
          onClick={handleLogout}
          title="Sign out"
          className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer rounded-md hover:bg-slate-100"
        >
          <Power className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
