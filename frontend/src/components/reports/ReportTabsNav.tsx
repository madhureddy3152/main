import React, { useRef, useEffect, useState, useMemo } from "react";
import {
  LayoutDashboard,
  AlertOctagon,
  ShieldCheck,
  Users2,
  UserCheck,
  Building2,
  FolderTree,
  CheckCircle2,
  Repeat,
  CalendarRange
} from "lucide-react";
import { useAuthStore } from "../../store/authStore";
import { getReportingRoleType } from "../../utils/roleUtils";

export type ReportTabKey =
  | "overview"
  | "monthly"
  | "incidents"
  | "sla"
  | "assignment_groups"
  | "agents"
  | "customers"
  | "categories"
  | "resolution"
  | "reopened";

interface TabItem {
  key: ReportTabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const REPORT_TABS: TabItem[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "incidents", label: "Incidents", icon: AlertOctagon },
  { key: "sla", label: "SLA", icon: ShieldCheck },
  { key: "assignment_groups", label: "Assignment Groups", icon: Users2 },
  { key: "agents", label: "Agents", icon: UserCheck },
  { key: "customers", label: "Customers", icon: Building2 },
  { key: "categories", label: "Categories", icon: FolderTree },
  { key: "resolution", label: "Resolution", icon: CheckCircle2 },
  { key: "reopened", label: "Reopened", icon: Repeat },
];

interface ReportTabsNavProps {
  activeTab: ReportTabKey;
  onSelectTab: (tab: ReportTabKey) => void;
  isCustomerUser?: boolean;
  reportingRole?: "msp_admin" | "customer_admin" | "manager" | "agent" | "end_user";
}

export const ReportTabsNav: React.FC<ReportTabsNavProps> = ({
  activeTab,
  onSelectTab,
  isCustomerUser = false,
  reportingRole,
}) => {
  const user = useAuthStore((s) => s.user);
  const effectiveRole = reportingRole || getReportingRoleType(user);

  const visibleTabs = useMemo(() => {
    if (effectiveRole === "agent") {
      return REPORT_TABS.filter((t) => !["customers", "assignment_groups", "agents"].includes(t.key));
    }
    if (effectiveRole === "manager" || isCustomerUser || effectiveRole === "customer_admin") {
      return REPORT_TABS.filter((t) => t.key !== "customers");
    }
    return REPORT_TABS;
  }, [effectiveRole, isCustomerUser]);

  // Ensure active tab is within visible tabs
  useEffect(() => {
    const isVisible = visibleTabs.some((t) => t.key === activeTab);
    if (!isVisible && visibleTabs.length > 0) {
      onSelectTab(visibleTabs[0].key);
    }
  }, [visibleTabs, activeTab, onSelectTab]);

  const containerRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [indicatorStyle, setIndicatorStyle] = useState<React.CSSProperties>({});

  // Calculate the sliding indicator position
  useEffect(() => {
    const updateIndicator = () => {
      const activeBtn = tabRefs.current.get(activeTab);
      const container = containerRef.current;
      if (activeBtn && container) {
        const containerRect = container.getBoundingClientRect();
        const btnRect = activeBtn.getBoundingClientRect();
        const left = btnRect.left - containerRect.left + container.scrollLeft;
        const width = btnRect.width;
        const height = btnRect.height;
        setIndicatorStyle((prev) => {
          if (prev.left === left && prev.width === width && prev.height === height) {
            return prev;
          }
          return { left, width, height };
        });

        // Smooth scroll active button into view if partially hidden
        if (btnRect.left < containerRect.left || btnRect.right > containerRect.right) {
          activeBtn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
        }
      }
    };

    updateIndicator();
    window.addEventListener("resize", updateIndicator);
    return () => window.removeEventListener("resize", updateIndicator);
  }, [activeTab, isCustomerUser, visibleTabs]);

  return (
    <div
      className="relative w-full"
      style={{
        background: "linear-gradient(135deg, rgba(255,255,255,0.85) 0%, rgba(241,245,249,0.95) 100%)",
        backdropFilter: "blur(12px)",
        borderRadius: "14px",
        border: "1px solid rgba(226,232,240,0.8)",
        padding: "4px",
        boxShadow: "0 1px 3px rgba(0,0,0,0.04), 0 4px 12px rgba(23,63,138,0.03)",
      }}
    >
      <div
        ref={containerRef}
        className="flex items-center w-full gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar relative"
        style={{ scrollBehavior: "smooth" }}
      >
        {/* Sliding active indicator */}
        <div
          className="absolute top-0 transition-all duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] z-0 pointer-events-none"
          style={{
            ...indicatorStyle,
            background: "linear-gradient(135deg, #173F8A 0%, #1E5BB0 50%, #2563EB 100%)",
            borderRadius: "10px",
            boxShadow: "0 2px 8px rgba(23,63,138,0.25), 0 0 0 1px rgba(23,63,138,0.08)",
          }}
        />

        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              ref={(el) => {
                if (el) tabRefs.current.set(tab.key, el);
              }}
              type="button"
              onClick={() => onSelectTab(tab.key)}
              className="relative z-10 flex-1 min-w-0 flex items-center justify-center gap-1.5 xl:gap-2 px-1.5 sm:px-2 xl:px-3 py-2 xl:py-2.5 text-[11px] sm:text-[11.5px] xl:text-[12.5px] whitespace-nowrap cursor-pointer select-none transition-all duration-200"
              style={{
                borderRadius: "10px",
                color: isActive ? "#ffffff" : "#64748B",
                fontWeight: isActive ? 700 : 500,
                letterSpacing: isActive ? "0.01em" : "normal",
              }}
            >
              <Icon
                className="h-[13px] w-[13px] xl:h-[15px] xl:w-[15px] shrink-0 transition-all duration-200"
                style={{
                  color: isActive ? "rgba(255,255,255,0.9)" : "#94A3B8",
                }}
              />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
