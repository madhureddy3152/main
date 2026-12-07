import { useState, useMemo, useEffect } from "react";
import { PaginationControl } from "../components/PaginationControl";
import {
    useSLAPolicies, useUpdateSLAPolicy, useMSPInternalSLA, useUpdateMSPInternalSLA,
    useBulkUpsertSLAPolicies, useSLATiers, useDeleteSLATier,
    type SLAPolicy, type SLATierResponse
} from "../hooks/useSLA";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { useManagerDashboard } from "../hooks/useAssignmentGroups";
import { useCustomers } from "../hooks/useCustomers";
import { useCustomerContextStore } from "../store/customerContextStore";
import { SLACountdownBadge } from "./IncidentDetail";
import { Clock, Edit3, Save, CheckCircle2, ShieldCheck, Building2, FileText, Plus, Settings2, Trash2, Edit2, Layers, X, Activity, AlertCircle, RefreshCw, Calendar } from "lucide-react";

import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { ProblemSLAManagementView } from "../components/sla/ProblemSLAManagementView";

export interface ContractDTO {
    id: string;
    msp_id: string;
    customer_id: string;
    contract_name: string;
    contract_number: string;
    contract_type: string;
    sla_template_name?: string;
    is_active: boolean;
}

export interface PriorityTarget {
    respMins: number;
    resMins: number;
    reopenMins: number;
}

export interface ReopenPolicyDef {
    maxReopenWindowHours: number;
    maxReopenWindowUnit?: "days" | "hrs" | "mins";
    reopenTimerBehavior: "resume" | "reset" | "grace";
    reopenAssignmentRoute: "previous_engineer" | "support_group_queue";
    autoCloseDays?: number;
}

export interface SlaBusinessHoursDef {
    mode: "24x7" | "8x5" | "custom";
    scheduleText: string;
    timezone?: string;
}

export interface SlaTierDef {
    id: string;
    name: string;
    description: string;
    customer_id?: string;
    msp_id?: string;
    businessHours: SlaBusinessHoursDef;
    reopenPolicy: ReopenPolicyDef;
    p1: PriorityTarget;
    p2: PriorityTarget;
    p3: PriorityTarget;
    p4: PriorityTarget;
}

const DEFAULT_TIERS: SlaTierDef[] = [];

type TimeUnit = "mins" | "hrs" | "days";

const toMinutes = (val: number | string, unit: TimeUnit): number => {
    if (val === "" || isNaN(Number(val))) return 0;
    const n = Number(val);
    if (unit === "days") return Math.round(n * 1440);
    if (unit === "hrs") return Math.round(n * 60);
    return Math.round(n);
};

const convertTimeUnit = (val: number | string, fromUnit: TimeUnit, toUnit: TimeUnit): number | "" => {
    if (val === "" || isNaN(Number(val))) return "";
    if (fromUnit === toUnit) return typeof val === "number" ? val : Number(val);
    const mins = toMinutes(val, fromUnit);
    if (toUnit === "days") {
        const d = mins / 1440;
        return Math.round(d * 100) / 100;
    }
    if (toUnit === "hrs") {
        const h = mins / 60;
        return Math.round(h * 100) / 100;
    }
    return Math.round(mins);
};

const fromMinsToUnit = (mins: number, unit: TimeUnit): number => {
    if (!mins || mins <= 0) return 0;
    if (unit === "days") return Math.round((mins / 1440) * 100) / 100;
    if (unit === "hrs") return Math.round((mins / 60) * 100) / 100;
    return Math.round(mins);
};

const determineBestUnit = (valuesInMinutes: number[]): TimeUnit => {
    if (!valuesInMinutes || valuesInMinutes.length === 0) return "mins";
    const valid = valuesInMinutes.filter((v) => v > 0);
    if (valid.length === 0) return "mins";
    const allDivBy1440 = valid.every((v) => v >= 1440 && v % 1440 === 0);
    if (allDivBy1440) return "days";
    const allDivBy60 = valid.every((v) => v >= 60 && v % 60 === 0);
    if (allDivBy60) return "hrs";
    return "mins";
};

const fromMinutes = (mins: number): { value: number; unit: TimeUnit } => {
    if (!mins || mins <= 0) return { value: 1, unit: "mins" };
    if (mins % 1440 === 0 && mins >= 1440) {
        return { value: mins / 1440, unit: "days" };
    }
    if (mins % 60 === 0 && mins >= 60) {
        return { value: mins / 60, unit: "hrs" };
    }
    return { value: mins, unit: "mins" };
};

const toHoursAndDays = (val: number | "", unit: "days" | "hrs" | "mins") => {
    if (val === "" || isNaN(Number(val))) return { autoCloseDays: 2, reopenWindowHours: 48 };
    const n = Math.max(1, Number(val));
    if (unit === "mins") {
        const hours = Math.round((n / 60) * 10000) / 10000;
        const days = Math.round((n / 1440) * 10000) / 10000;
        return { autoCloseDays: days, reopenWindowHours: hours };
    }
    if (unit === "hrs") {
        const hours = n;
        const days = Math.round((n / 24) * 10000) / 10000;
        return { autoCloseDays: days, reopenWindowHours: hours };
    }
    return { autoCloseDays: n, reopenWindowHours: n * 24 };
};

const normalizeReopenUnit = (unit?: string | null): "days" | "hrs" | "mins" | null => {
    const u = (unit || "").trim().toLowerCase();
    if (u === "mins" || u === "min" || u === "minute" || u === "minutes") return "mins";
    if (u === "hrs" || u === "hr" || u === "hour" || u === "hours") return "hrs";
    if (u === "days" || u === "day" || u === "d") return "days";
    return null;
};

const fromReopenHoursToUnitAndValue = (hours?: number, days?: number, preferredUnit?: string | null): { value: number; unit: "days" | "hrs" | "mins" } => {
    let totalMins = 0;
    if (hours !== undefined && hours !== null && hours > 0) {
        totalMins = Math.round(hours * 60);
    } else if (days !== undefined && days !== null && days > 0) {
        totalMins = Math.round(days * 1440);
    } else {
        return { value: 2, unit: normalizeReopenUnit(preferredUnit) || "days" };
    }

    const explicitUnit = normalizeReopenUnit(preferredUnit);
    if (explicitUnit === "mins") {
        return { value: Math.max(1, totalMins), unit: "mins" };
    }
    if (explicitUnit === "hrs") {
        const hrsVal = totalMins / 60;
        return { value: Number.isInteger(hrsVal) ? hrsVal : Number(hrsVal.toFixed(2)), unit: "hrs" };
    }
    if (explicitUnit === "days") {
        const daysVal = totalMins / 1440;
        return { value: Number.isInteger(daysVal) ? daysVal : Number(daysVal.toFixed(2)), unit: "days" };
    }

    if (totalMins < 60) {
        return { value: totalMins, unit: "mins" };
    }
    if (totalMins % 1440 === 0 && totalMins >= 1440) {
        return { value: totalMins / 1440, unit: "days" };
    }
    if (totalMins % 60 === 0) {
        return { value: totalMins / 60, unit: "hrs" };
    }
    return { value: totalMins, unit: "mins" };
};

const convertAutoCloseUnit = (val: number | "", fromUnit: "days" | "hrs" | "mins", toUnit: "days" | "hrs" | "mins"): number | "" => {
    if (val === "" || isNaN(Number(val))) return "";
    if (fromUnit === toUnit) return val;
    const mins = fromUnit === "days" ? Number(val) * 1440 : fromUnit === "hrs" ? Number(val) * 60 : Number(val);
    if (toUnit === "days") return Math.round((mins / 1440) * 100) / 100;
    if (toUnit === "hrs") return Math.round((mins / 60) * 100) / 100;
    return Math.round(mins);
};

const formatAutoCloseHelperText = (val: number | "", unit: "days" | "hrs" | "mins") => {
    if (val === "" || isNaN(Number(val))) {
        return "Specify the window before resolved incidents automatically close and can no longer be reopened.";
    }
    const n = Number(val);
    if (unit === "mins") {
        return `Set to ${n} min${n === 1 ? "" : "s"} max reopen window & auto-close threshold.`;
    }
    if (unit === "hrs") {
        return `Set to ${n} hour${n === 1 ? "" : "s"} (${n * 60} mins max reopen window & auto-close threshold).`;
    }
    return `Set to ${n} day${n === 1 ? "" : "s"} (${n * 24} hours max reopen window & auto-close threshold).`;
};

const formatAutoCloseRuleText = (val: number | "", unit: "days" | "hrs" | "mins") => {
    if (val === "" || isNaN(Number(val))) {
        return "Specify the time after which inactive resolved incidents automatically close.";
    }
    const n = Number(val);
    if (unit === "mins") {
        return `Resolved incidents automatically close if no user action occurs after ${n} min${n === 1 ? "" : "s"}.`;
    }
    if (unit === "hrs") {
        return `Resolved incidents automatically close if no user action occurs after ${n} hour${n === 1 ? "" : "s"}.`;
    }
    return `Resolved incidents automatically close if no user action occurs after ${n} day${n === 1 ? "" : "s"} (${n * 24} hours).`;
};

const formatReopenDisplay = (hours?: number, days?: number, preferredUnit?: string | null) => {
    const parsed = fromReopenHoursToUnitAndValue(hours, days, preferredUnit);
    if (parsed.unit === "mins") {
        return `${parsed.value} Minute${parsed.value === 1 ? "" : "s"} Post-Resolution`;
    }
    if (parsed.unit === "hrs") {
        return `${parsed.value} Hour${parsed.value === 1 ? "" : "s"} Post-Resolution`;
    }
    return `${parsed.value} Day${parsed.value === 1 ? "" : "s"} (${Number((parsed.value * 24).toFixed(2))}h) Post-Resolution`;
};

const formatMins = (mins: number) => {
    if (!mins || mins <= 0) return "N/A";
    if (mins < 60) return `${mins} mins`;
    if (mins < 1440) {
        const h = mins / 60;
        return Number.isInteger(h) ? `${h} hrs` : `${h.toFixed(1)} hrs (${mins}m)`;
    }
    const d = mins / 1440;
    return Number.isInteger(d) ? `${d} day${d > 1 ? "s" : ""}` : `${d.toFixed(1)} days (${mins}m)`;
};

export function SLAManagementPage({ initialTab = "tiers" }: { initialTab?: "tiers" | "contracts" | "targets" | "performance" }) {
    const user = useAuthStore((s) => s.user);
    const { customerSlug } = useParams<{ customerSlug?: string }>();
    const tierInfo = getUserTierInfo(user);
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const { data: customers } = useCustomers();
    const { selectedCustomerId, setSelectedCustomerId } = useCustomerContextStore();

    // Auto-resolve customer from URL slug or parameters on page refresh
    const urlCustomerId = useMemo(() => {
        if (!customerSlug || !customers) return null;
        const matched = customers.find(c => 
            c.id === customerSlug || 
            (c.slug && c.slug.toLowerCase() === customerSlug.toLowerCase()) || 
            (c.code && c.code.toLowerCase() === customerSlug.toLowerCase())
        );
        return matched?.id || null;
    }, [customerSlug, customers]);

    const isCustomerScope = tierInfo.isCustomerAdmin || !!user?.customer_id;
    const effectiveCustomerId = isCustomerScope
        ? user?.customer_id
        : (urlCustomerId || (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal" ? selectedCustomerId : null));

    const [activeTab, setActiveTab] = useState<"tiers" | "contracts" | "targets" | "performance">(initialTab);
    const [mainSlaTab, setMainSlaTab] = useState<"incident" | "problem">("incident");

    // Contracts Query
    const { data: contracts, isLoading: isLoadingContracts } = useQuery<ContractDTO[]>({
        queryKey: ["contracts"],
        queryFn: async () => {
            const { data } = await api.get<ContractDTO[]>("/contracts");
            return data;
        },
    });

    const { data: policies, isLoading: isLoadingPolicies } = useSLAPolicies(effectiveCustomerId || undefined);
    const { data: dbTiers = [], isLoading: isLoadingTiers } = useSLATiers(effectiveCustomerId || undefined);
    const { data: internalSlaConfig } = useMSPInternalSLA();
    const updateInternalSla = useUpdateMSPInternalSLA();
    const { data: managerMetrics } = useManagerDashboard(user?.id);
    const updateSLA = useUpdateSLAPolicy();
    const bulkUpsertSLA = useBulkUpsertSLAPolicies();
    const deleteSLATier = useDeleteSLATier();

    // SLA Tiers mapped directly from the database
    const slaTiers: SlaTierDef[] = useMemo(() => {
        if (!dbTiers || dbTiers.length === 0) return [];
        return dbTiers.map((t) => ({
            id: t.name,
            name: t.name,
            description: t.description || "",
            customer_id: t.customer_id ? String(t.customer_id) : undefined,
            msp_id: t.msp_id ? String(t.msp_id) : undefined,
            businessHours: {
                mode: (t.business_hours_mode as any) || "24x7",
                scheduleText: t.business_hours_text || (t.business_hours_mode === "8x5" ? "Mon-Fri Standard Business Hours (09:00 - 18:00)" : "24x7 Continuous Calendar Hours (365 Days / 24 Hours)"),
                timezone: "IST (+5:30)",
            },
            reopenPolicy: {
                maxReopenWindowHours: t.reopen_window_hours ?? 48,
                maxReopenWindowUnit: normalizeReopenUnit(t.reopen_window_unit) || undefined,
                reopenTimerBehavior: (t.reopen_timer_behavior as any) || "resume",
                reopenAssignmentRoute: (t.reopen_assignment_route as any) || "previous_engineer",
                autoCloseDays: t.auto_close_days ?? 3,
            },
            p1: { 
                respMins: t.p1?.respMins ?? (t as any).data?.find((d: any) => d.priority?.includes("P1"))?.respMins ?? 15, 
                resMins: t.p1?.resMins ?? (t as any).data?.find((d: any) => d.priority?.includes("P1"))?.resMins ?? 120, 
                reopenMins: t.p1?.reopenMins ?? t.p1?.respMins ?? 15 
            },
            p2: { 
                respMins: t.p2?.respMins ?? (t as any).data?.find((d: any) => d.priority?.includes("P2"))?.respMins ?? 30, 
                resMins: t.p2?.resMins ?? (t as any).data?.find((d: any) => d.priority?.includes("P2"))?.resMins ?? 240, 
                reopenMins: t.p2?.reopenMins ?? t.p2?.respMins ?? 30 
            },
            p3: { 
                respMins: t.p3?.respMins ?? (t as any).data?.find((d: any) => d.priority?.includes("P3"))?.respMins ?? 60, 
                resMins: t.p3?.resMins ?? (t as any).data?.find((d: any) => d.priority?.includes("P3"))?.resMins ?? 480, 
                reopenMins: t.p3?.reopenMins ?? t.p3?.respMins ?? 60 
            },
            p4: { 
                respMins: t.p4?.respMins ?? (t as any).data?.find((d: any) => d.priority?.includes("P4"))?.respMins ?? 120, 
                resMins: t.p4?.resMins ?? (t as any).data?.find((d: any) => d.priority?.includes("P4"))?.resMins ?? 1440, 
                reopenMins: t.p4?.reopenMins ?? t.p4?.respMins ?? 120 
            },
        }));
    }, [dbTiers]);

    // Pagination for SLA Tiers (10 per page by default)
    const [tierPage, setTierPage] = useState(1);
    const [tierPageSize, setTierPageSize] = useState(10);

    const totalTiers = slaTiers.length;
    const totalTierPages = Math.ceil(totalTiers / tierPageSize) || 1;

    useEffect(() => {
        if (tierPage > totalTierPages && totalTierPages > 0) {
            setTierPage(1);
        }
    }, [tierPage, totalTierPages]);

    const paginatedTiers = useMemo(() => {
        const start = (tierPage - 1) * tierPageSize;
        return slaTiers.slice(start, start + tierPageSize);
    }, [slaTiers, tierPage, tierPageSize]);

    const displayedTiers = isCustomerScope ? slaTiers : paginatedTiers;

    // Modals state
    const [isContractModalOpen, setIsContractModalOpen] = useState(false);
    const [isTierModalOpen, setIsTierModalOpen] = useState(false);

    // New Contract Form
    const [newCustId, setNewCustId] = useState("");
    const [newContractName, setNewContractName] = useState("");
    const [newContractNum, setNewContractNum] = useState("");
    const [newContractType, setNewContractType] = useState("");

    // New Tier Form (Dedicated Isolated State for Add Modal)
    const [newTierName, setNewTierName] = useState("");
    const [newTierDesc, setNewTierDesc] = useState("");
    const [tierP1Resp, setTierP1Resp] = useState<number | "">("");
    const [tierP1Res, setTierP1Res] = useState<number | "">("");
    const [tierP2Resp, setTierP2Resp] = useState<number | "">("");
    const [tierP2Res, setTierP2Res] = useState<number | "">("");
    const [tierP3Resp, setTierP3Resp] = useState<number | "">("");
    const [tierP3Res, setTierP3Res] = useState<number | "">("");
    const [tierP4Resp, setTierP4Resp] = useState<number | "">("");
    const [tierP4Res, setTierP4Res] = useState<number | "">("");

    const [addTierUnit, setAddTierUnit] = useState<TimeUnit>("mins");
    const setAddRespUnit = (unit: TimeUnit) => setAddTierUnit(unit);
    const setAddResUnit = (unit: TimeUnit) => setAddTierUnit(unit);
    const [newTierAutoCloseUnit, setNewTierAutoCloseUnit] = useState<"days" | "hrs" | "mins">("days");

    const handleAddTierUnitChange = (newUnit: TimeUnit) => {
        setTierP1Resp((prev) => convertTimeUnit(prev, addTierUnit, newUnit));
        setTierP2Resp((prev) => convertTimeUnit(prev, addTierUnit, newUnit));
        setTierP3Resp((prev) => convertTimeUnit(prev, addTierUnit, newUnit));
        setTierP4Resp((prev) => convertTimeUnit(prev, addTierUnit, newUnit));
        setTierP1Res((prev) => convertTimeUnit(prev, addTierUnit, newUnit));
        setTierP2Res((prev) => convertTimeUnit(prev, addTierUnit, newUnit));
        setTierP3Res((prev) => convertTimeUnit(prev, addTierUnit, newUnit));
        setTierP4Res((prev) => convertTimeUnit(prev, addTierUnit, newUnit));
        setAddTierUnit(newUnit);
    };

    const [newTierBhMode, setNewTierBhMode] = useState<"" | "24x7" | "8x5">("");
    const [newTierBhText, setNewTierBhText] = useState("");
    const [newTierTimezone, setNewTierTimezone] = useState("");
    const [newWorkDays, setNewWorkDays] = useState<string[]>([]);
    const [newStartTime, setNewStartTime] = useState("");
    const [newEndTime, setNewEndTime] = useState("");

    const [newTierReopenWindow, setNewTierReopenWindow] = useState<number | "">("");
    const [newTierReopenBehavior, setNewTierReopenBehavior] = useState<"" | "resume" | "reset" | "grace">("");
    const [newTierReopenRoute, setNewTierReopenRoute] = useState("");
    const [newTierAutoCloseDays, setNewTierAutoCloseDays] = useState<number | "">("");

    const [modalSubTab, setModalSubTab] = useState<"timers" | "schedule" | "reopen">("timers");
    const [addModalError, setAddModalError] = useState<string | null>(null);
    const [editModalError, setEditModalError] = useState<string | null>(null);

    const ALL_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    const toggleNewWorkDay = (day: string) => {
        const nextDays = newWorkDays.includes(day)
            ? newWorkDays.filter((d) => d !== day)
            : [...newWorkDays, day];
        setNewWorkDays(nextDays);
        generateNewScheduleText(newTierBhMode, nextDays, newStartTime, newEndTime, newTierTimezone);
    };

    const generateNewScheduleText = (mode: string, days: string[], start: string, end: string, tz: string) => {
        if (!mode) return;
        if (mode === "24x7") {
            setNewTierBhText(tz ? `24x7 Continuous Calendar Hours (365 Days / 24 Hours - ${tz})` : "24x7 Continuous Calendar Hours (365 Days / 24 Hours)");
        } else if (mode === "8x5") {
            const dayRange = days.length === 5 && days.includes("Mon") && days.includes("Fri")
                ? "Mon-Fri"
                : days.length === 6 && days.includes("Mon") && days.includes("Sat")
                    ? "Mon-Sat"
                    : days.length === 7
                        ? "Mon-Sun (All 7 Days)"
                        : days.length > 0 ? days.join(", ") : "Custom Days";
            const timeRange = (start || end) ? `(${start || "09:00"} - ${end || "18:00"}${tz ? ` ${tz}` : ""})` : (tz ? `(${tz})` : "");
            setNewTierBhText(`${dayRange} Custom Business Hours ${timeRange}`.trim());
        }
    };

    const resetNewTierForm = () => {
        setAddModalError(null);
        setNewTierName("");
        setNewTierDesc("");
        setTierP1Resp("");
        setTierP1Res("");
        setTierP2Resp("");
        setTierP2Res("");
        setTierP3Resp("");
        setTierP3Res("");
        setTierP4Resp("");
        setTierP4Res("");
        setNewTierBhMode("");
        setNewTierBhText("");
        setNewTierTimezone("");
        setNewWorkDays([]);
        setNewStartTime("");
        setNewEndTime("");
        setNewTierReopenWindow("");
        setNewTierReopenBehavior("");
        setNewTierReopenRoute("");
        setNewTierAutoCloseDays("");
        setAddTierUnit("mins");
        setNewTierAutoCloseUnit("days");
    };

    const handleOpenAddTierModal = () => {
        setAddModalError(null);
        setModalSubTab("timers");
        resetNewTierForm();
        setIsTierModalOpen(true);
    };

    const handleCloseAddTierModal = () => {
        setIsTierModalOpen(false);
        setAddModalError(null);
        resetNewTierForm();
    };

    // Edit Tier Modal State
    const [editingTier, setEditingTier] = useState<SlaTierDef | null>(null);
    const [editTierName, setEditTierName] = useState("");
    const [editTierDesc, setEditTierDesc] = useState("");
    const [editTierBhMode, setEditTierBhMode] = useState<"24x7" | "8x5">("24x7");
    const [editTierBhText, setEditTierBhText] = useState("");
    const [editTierTimezone, setEditTierTimezone] = useState("IST (+5:30)");
    const [editTierReopenRoute, setEditTierReopenRoute] = useState("previous_engineer");
    const [editWorkDays, setEditWorkDays] = useState<string[]>(["Mon", "Tue", "Wed", "Thu", "Fri"]);
    const [editStartTime, setEditStartTime] = useState("09:00");
    const [editEndTime, setEditEndTime] = useState("18:00");
    const [editTierReopenWindow, setEditTierReopenWindow] = useState<number | "">(48);
    const [editTierReopenBehavior, setEditTierReopenBehavior] = useState<"resume" | "reset" | "grace">("resume");
    const [editTierAutoCloseDays, setEditTierAutoCloseDays] = useState<number | "">(3);

    const toggleWorkDay = (day: string) => {
        const nextDays = editWorkDays.includes(day)
            ? editWorkDays.filter((d) => d !== day)
            : [...editWorkDays, day];
        setEditWorkDays(nextDays);
        generateScheduleText(editTierBhMode, nextDays, editStartTime, editEndTime, editTierTimezone);
    };

    const generateScheduleText = (mode: string, days: string[], start: string, end: string, tz: string) => {
        if (mode === "24x7") {
            setEditTierBhText("24x7 Continuous Calendar Hours (365 Days / 24 Hours)");
        } else {
            const isStandardMonFri = days.length === 5 && ["Mon", "Tue", "Wed", "Thu", "Fri"].every((d) => days.includes(d));
            const isStandardMonSat = days.length === 6 && ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].every((d) => days.includes(d));
            const dayRange = isStandardMonFri
                ? "Mon-Fri"
                : isStandardMonSat
                    ? "Mon-Sat"
                    : days.length === 7
                        ? "Mon-Sun (All 7 Days)"
                        : days.join(", ");
            setEditTierBhText(`${dayRange} Custom Business Hours (${start} - ${end} ${tz})`);
        }
    };

    // Priority timers state for editing
    const [editP1Resp, setEditP1Resp] = useState<number | "">(15);
    const [editP1Res, setEditP1Res] = useState<number | "">(120);
    const [editP1Reopen, setEditP1Reopen] = useState(15);

    const [editP2Resp, setEditP2Resp] = useState<number | "">(30);
    const [editP2Res, setEditP2Res] = useState<number | "">(240);
    const [editP2Reopen, setEditP2Reopen] = useState(30);

    const [editP3Resp, setEditP3Resp] = useState<number | "">(60);
    const [editP3Res, setEditP3Res] = useState<number | "">(480);
    const [editP3Reopen, setEditP3Reopen] = useState(60);

    const [editP4Resp, setEditP4Resp] = useState<number | "">(120);
    const [editP4Res, setEditP4Res] = useState<number | "">(1440);
    const [editP4Reopen, setEditP4Reopen] = useState(120);

    const [editTargetUnit, setEditTargetUnit] = useState<TimeUnit>("mins");
    const [editTierAutoCloseUnit, setEditTierAutoCloseUnit] = useState<"days" | "hrs" | "mins">("days");

    const handleEditTargetUnitChange = (newUnit: TimeUnit) => {
        setEditP1Resp((prev) => convertTimeUnit(prev, editTargetUnit, newUnit));
        setEditP2Resp((prev) => convertTimeUnit(prev, editTargetUnit, newUnit));
        setEditP3Resp((prev) => convertTimeUnit(prev, editTargetUnit, newUnit));
        setEditP4Resp((prev) => convertTimeUnit(prev, editTargetUnit, newUnit));
        setEditP1Res((prev) => convertTimeUnit(prev, editTargetUnit, newUnit));
        setEditP2Res((prev) => convertTimeUnit(prev, editTargetUnit, newUnit));
        setEditP3Res((prev) => convertTimeUnit(prev, editTargetUnit, newUnit));
        setEditP4Res((prev) => convertTimeUnit(prev, editTargetUnit, newUnit));
        setEditTargetUnit(newUnit);
    };

    function parseScheduleDetails(text: string) {
        let days: string[] = ["Mon", "Tue", "Wed", "Thu", "Fri"];
        let startTime = "09:00";
        let endTime = "18:00";
        let timezone = "IST (+5:30)";

        if (!text) {
            return { days, startTime, endTime, timezone };
        }

        const ALL_DAYS_LIST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

        if (text.includes("Mon-Fri")) {
            days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
        } else if (text.includes("Mon-Sat")) {
            days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        } else if (text.includes("Mon-Sun")) {
            days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
        } else {
            const foundDays = ALL_DAYS_LIST.filter((d) => {
                const regex = new RegExp(`\\b${d}\\b`, "i");
                return regex.test(text);
            });
            if (foundDays.length > 0) {
                days = foundDays;
            }
        }

        const timeMatch = text.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
        if (timeMatch) {
            startTime = timeMatch[1].padStart(5, "0");
            endTime = timeMatch[2].padStart(5, "0");
        }

        const tzMatch = text.match(/(IST\s*\(\+5:30\)|UTC\s*\(\+0:00\)|EST\s*\(-5:00\)|PST\s*\(-8:00\)|CST\s*\(-6:00\)|GMT\s*\(\+0:00\))/i);
        if (tzMatch) {
            timezone = tzMatch[1];
        }

        return { days, startTime, endTime, timezone };
    }

    const handleStartEditTier = (tier: SlaTierDef) => {
        setEditModalError(null);
        setModalSubTab("timers");
        setEditingTier(tier);
        setEditTierName(tier.name);
        setEditTierDesc(tier.description);
        const mode = tier.businessHours?.mode || "24x7";
        setEditTierBhMode(mode);
        const schedText = tier.businessHours?.scheduleText || "24x7 Continuous Calendar Hours (365 Days / 24 Hours)";
        setEditTierBhText(schedText);

        const parsed = parseScheduleDetails(schedText);
        setEditWorkDays(parsed.days);
        setEditStartTime(parsed.startTime);
        setEditEndTime(parsed.endTime);
        setEditTierTimezone(parsed.timezone);

        const parsedReopen = fromReopenHoursToUnitAndValue(
            tier.reopenPolicy?.maxReopenWindowHours,
            tier.reopenPolicy?.autoCloseDays,
            tier.reopenPolicy?.maxReopenWindowUnit
        );
        setEditTierReopenWindow(tier.reopenPolicy?.maxReopenWindowHours ?? (parsedReopen.unit === "mins" ? parsedReopen.value / 60 : parsedReopen.unit === "hrs" ? parsedReopen.value : parsedReopen.value * 24));
        setEditTierReopenBehavior(tier.reopenPolicy?.reopenTimerBehavior || "resume");
        setEditTierReopenRoute(tier.reopenPolicy?.reopenAssignmentRoute || "previous_engineer");
        setEditTierAutoCloseDays(parsedReopen.value);
        setEditTierAutoCloseUnit(parsedReopen.unit);

        const respMinsArr = [tier.p1?.respMins, tier.p2?.respMins, tier.p3?.respMins, tier.p4?.respMins].filter(Boolean) as number[];
        const resMinsArr = [tier.p1?.resMins, tier.p2?.resMins, tier.p3?.resMins, tier.p4?.resMins].filter(Boolean) as number[];

        const initUnit: TimeUnit = determineBestUnit([...respMinsArr, ...resMinsArr]);

        setEditTargetUnit(initUnit);

        setEditP1Resp(fromMinsToUnit(tier.p1?.respMins || 15, initUnit));
        setEditP1Res(fromMinsToUnit(tier.p1?.resMins || 120, initUnit));
        setEditP1Reopen(Math.max(1, tier.p1?.reopenMins || tier.p1?.respMins || 15));

        setEditP2Resp(fromMinsToUnit(tier.p2?.respMins || 30, initUnit));
        setEditP2Res(fromMinsToUnit(tier.p2?.resMins || 240, initUnit));
        setEditP2Reopen(Math.max(1, tier.p2?.reopenMins || tier.p2?.respMins || 30));

        setEditP3Resp(fromMinsToUnit(tier.p3?.respMins || 60, initUnit));
        setEditP3Res(fromMinsToUnit(tier.p3?.resMins || 480, initUnit));
        setEditP3Reopen(Math.max(1, tier.p3?.reopenMins || tier.p3?.respMins || 60));

        setEditP4Resp(fromMinsToUnit(tier.p4?.respMins || 120, initUnit));
        setEditP4Res(fromMinsToUnit(tier.p4?.resMins || 1440, initUnit));
        setEditP4Reopen(Math.max(1, tier.p4?.reopenMins || tier.p4?.respMins || 120));
    };

    const validateEditTierTimers = (): boolean => {
        setEditModalError(null);
        const normalizedEditName = editTierName.trim().toLowerCase();
        if (!normalizedEditName) {
            setEditModalError("Please enter SLA Tier Name.");
            setModalSubTab("timers");
            return false;
        }
        const duplicateTier = slaTiers.find((t) => {
            if (editingTier && t.name.trim().toLowerCase() === editingTier.name.trim().toLowerCase()) {
                return false;
            }
            return t.name.trim().toLowerCase() === normalizedEditName;
        });
        if (duplicateTier) {
            setEditModalError(`An SLA tier named "${editTierName.trim()}" already exists. Please use a unique tier name.`);
            setModalSubTab("timers");
            return false;
        }
        if (!editTierDesc.trim()) {
            setEditModalError("Please enter Tier Description.");
            setModalSubTab("timers");
            return false;
        }
        if (
            editP1Resp === "" || editP1Res === "" ||
            editP2Resp === "" || editP2Res === "" ||
            editP3Resp === "" || editP3Res === "" ||
            editP4Resp === "" || editP4Res === ""
        ) {
            setEditModalError("Please fill in Response and Resolution target times for all priorities (P1 to P4).");
            setModalSubTab("timers");
            return false;
        }
        const p1RespMins = toMinutes(editP1Resp, editTargetUnit);
        const p1ResMins = toMinutes(editP1Res, editTargetUnit);
        if (p1RespMins >= p1ResMins) {
            setEditModalError("For P1 - Critical: Target Response time must be smaller than Resolution time.");
            setModalSubTab("timers");
            return false;
        }
        const p2RespMins = toMinutes(editP2Resp, editTargetUnit);
        const p2ResMins = toMinutes(editP2Res, editTargetUnit);
        if (p2RespMins >= p2ResMins) {
            setEditModalError("For P2 - High: Target Response time must be smaller than Resolution time.");
            setModalSubTab("timers");
            return false;
        }
        const p3RespMins = toMinutes(editP3Resp, editTargetUnit);
        const p3ResMins = toMinutes(editP3Res, editTargetUnit);
        if (p3RespMins >= p3ResMins) {
            setEditModalError("For P3 - Moderate: Target Response time must be smaller than Resolution time.");
            setModalSubTab("timers");
            return false;
        }
        const p4RespMins = toMinutes(editP4Resp, editTargetUnit);
        const p4ResMins = toMinutes(editP4Res, editTargetUnit);
        if (p4RespMins >= p4ResMins) {
            setEditModalError("For P4 - Low: Target Response time must be smaller than Resolution time.");
            setModalSubTab("timers");
            return false;
        }
        return true;
    };

    const validateEditTierSchedule = (): boolean => {
        if (!validateEditTierTimers()) return false;
        if (!editTierBhMode) {
            setEditModalError("Please select a Coverage Mode in 'Business Hours & Schedule'.");
            setModalSubTab("schedule");
            return false;
        }
        if (!editTierTimezone) {
            setEditModalError("Please select an Operating Timezone in 'Business Hours & Schedule'.");
            setModalSubTab("schedule");
            return false;
        }
        if (!editTierBhText.trim()) {
            setEditModalError("Please enter Business Hours Schedule Text in 'Business Hours & Schedule'.");
            setModalSubTab("schedule");
            return false;
        }
        return true;
    };

    const handleSaveEditedTier = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingTier) return;
        if (!validateEditTierTimers()) return;
        if (!validateEditTierSchedule()) return;
        if (!editTierReopenBehavior) {
            setEditModalError("Please select a Reopen SLA Timer Policy in 'Reopen & Routing Governance'.");
            setModalSubTab("reopen");
            return;
        }
        if (editTierAutoCloseDays === "") {
            setEditModalError("Please enter Max Reopen & Auto-Close Window in 'Reopen & Routing Governance'.");
            setModalSubTab("reopen");
            return;
        }

        const targetCustId = isCustomerScope ? (user?.customer_id || undefined) : (editingTier?.customer_id || undefined);

        const autoCloseCalc = toHoursAndDays(editTierAutoCloseDays, editTierAutoCloseUnit);

        try {
            await bulkUpsertSLA.mutateAsync({
                name: editTierName.trim(),
                tier_name: editTierName.trim(),
                original_tier_name: editingTier.name,
                description: editTierDesc,
                items: [
                    { name: `${editTierName.trim()} - P1`, description: editTierDesc, priority: "P1 - Critical", response_time_minutes: Math.max(1, toMinutes(editP1Resp, editTargetUnit)), resolution_time_minutes: Math.max(1, toMinutes(editP1Res, editTargetUnit)) },
                    { name: `${editTierName.trim()} - P2`, description: editTierDesc, priority: "P2 - High", response_time_minutes: Math.max(1, toMinutes(editP2Resp, editTargetUnit)), resolution_time_minutes: Math.max(1, toMinutes(editP2Res, editTargetUnit)) },
                    { name: `${editTierName.trim()} - P3`, description: editTierDesc, priority: "P3 - Moderate", response_time_minutes: Math.max(1, toMinutes(editP3Resp, editTargetUnit)), resolution_time_minutes: Math.max(1, toMinutes(editP3Res, editTargetUnit)) },
                    { name: `${editTierName.trim()} - P4`, description: editTierDesc, priority: "P4 - Low", response_time_minutes: Math.max(1, toMinutes(editP4Resp, editTargetUnit)), resolution_time_minutes: Math.max(1, toMinutes(editP4Res, editTargetUnit)) },
                ],
                business_hours_mode: editTierBhMode,
                business_hours_text: editTierBhText || (editTierBhMode === "24x7" ? "24x7 Continuous Calendar Hours (365 Days / 24 Hours)" : "Mon-Fri Standard Business Hours (09:00 - 18:00)"),
                reopen_window_hours: autoCloseCalc.reopenWindowHours,
                reopen_window_unit: editTierAutoCloseUnit,
                reopen_timer_behavior: editTierReopenBehavior,
                reopen_assignment_route: editingTier.reopenPolicy?.reopenAssignmentRoute || editTierReopenRoute || "previous_engineer",
                auto_close_days: autoCloseCalc.autoCloseDays,
                customer_id: targetCustId,
            });

            setEditingTier(null);
            queryClient.invalidateQueries({ queryKey: ["sla-tiers"] });
            queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
            queryClient.invalidateQueries({ queryKey: ["incidents"] });
            queryClient.invalidateQueries({ queryKey: ["queues"] });
        } catch (err: any) {
            console.error("Failed to update SLA tier in database:", err);
            const errMsg = err?.response?.data?.detail || err?.message || "Failed to update SLA tier in database.";
            setEditModalError(errMsg);
        }
    };

    const handleDeleteTier = async (name: string, customerId?: string) => {
        const tierName = name;
        if (confirm(`Delete SLA Tier "${tierName}" from database?`)) {
            const targetCustId = customerId || undefined;

            try {
                await deleteSLATier.mutateAsync({ tierName, customerId: targetCustId });
            } catch (err: any) {
                console.error("Failed to delete SLA tier from database:", err);
                const errMsg = err?.response?.data?.detail || err?.message || "Failed to delete SLA tier from database.";
                alert(errMsg);
            }
        }
    };

    const handleClearAllTiers = () => {
        if (confirm("Remove all SLA Tiers? You can manually add each SLA tier.")) {
            const targetCustId = (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal")
                ? selectedCustomerId
                : (isCustomerScope ? user?.customer_id : undefined);

            api.delete(targetCustId ? `/sla/tiers?customer_id=${targetCustId}` : "/sla/tiers")
                .then(() => {
                    queryClient.invalidateQueries({ queryKey: ["sla-tiers"] });
                    queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
                })
                .catch((err: any) => {
                    console.error("Failed to clear tiers", err);
                    const errMsg = err?.response?.data?.detail || err?.message || "Failed to clear SLA tiers.";
                    alert(errMsg);
                });
        }
    };

    // Policy Edit State
    const [editingId, setEditingId] = useState<string | null>(null);
    const [responseTime, setResponseTime] = useState<number>(15);
    const [resolutionTime, setResolutionTime] = useState<number>(120);
    const [businessHoursOnly, setBusinessHoursOnly] = useState<boolean>(true);


    const selectedCustomer = customers?.find((c) => c.id === selectedCustomerId);

    const startEdit = (policy: SLAPolicy) => {
        setEditingId(policy.id || null);
        setResponseTime(policy.response_time_minutes ?? 15);
        setResolutionTime(policy.resolution_time_minutes ?? 120);
        setBusinessHoursOnly(policy.business_hours_only ?? true);
    };

    const handleSavePolicy = (id: string) => {
        if (Number(responseTime) >= Number(resolutionTime)) {
            alert("Target Response time must be smaller than Resolution time.");
            return;
        }
        updateSLA.mutate(
            {
                id,
                updates: {
                    response_time_minutes: Number(responseTime),
                    resolution_time_minutes: Number(resolutionTime),
                    business_hours_only: businessHoursOnly,
                },
            },
            {
                onSuccess: () => {
                    setEditingId(null);
                    queryClient.invalidateQueries({ queryKey: ["incidents"] });
                    queryClient.invalidateQueries({ queryKey: ["queues"] });
                    queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
                    queryClient.invalidateQueries({ queryKey: ["sla-tiers"] });
                },
            }
        );
    };

    const handleCreateContract = async (e: React.FormEvent) => {
        e.preventDefault();
        const targetCust = customers?.find((c) => c.id === (newCustId || customers?.[0]?.id));
        const generatedName = `${targetCust?.name || 'Customer'} ${newContractType} Contract`;
        try {
            await api.post("/contracts", {
                customer_id: newCustId || customers?.[0]?.id,
                contract_name: newContractName || generatedName,
                contract_number: newContractNum || `CTR-${Math.floor(Math.random() * 9000 + 1000)}`,
                contract_type: newContractType,
                sla_template_name: `${newContractType} SLA Template`,
            });
            queryClient.invalidateQueries({ queryKey: ["contracts"] });
            setIsContractModalOpen(false);
            setNewContractName("");
            setNewContractNum("");
        } catch (err: any) {
            alert("Failed to provision customer SLA contract");
        }
    };

    const validateAddTierTimers = (): boolean => {
        setAddModalError(null);
        const normalizedNewName = newTierName.trim().toLowerCase();
        if (!normalizedNewName) {
            setAddModalError("Please enter an SLA Tier Name.");
            setModalSubTab("timers");
            return false;
        }
        const duplicateTier = slaTiers.find(
            (t) => t.name.trim().toLowerCase() === normalizedNewName
        );
        if (duplicateTier) {
            setAddModalError(`An SLA tier named "${newTierName.trim()}" already exists. Duplicate SLA tiers are not allowed.`);
            setModalSubTab("timers");
            return false;
        }
        if (!newTierDesc.trim()) {
            setAddModalError("Please enter Tier Description.");
            setModalSubTab("timers");
            return false;
        }
        if (
            tierP1Resp === "" || tierP1Res === "" ||
            tierP2Resp === "" || tierP2Res === "" ||
            tierP3Resp === "" || tierP3Res === "" ||
            tierP4Resp === "" || tierP4Res === ""
        ) {
            setAddModalError("Please fill in Response and Resolution target times for all priorities (P1 to P4).");
            setModalSubTab("timers");
            return false;
        }
        const p1RespMins = toMinutes(tierP1Resp, addTierUnit);
        const p1ResMins = toMinutes(tierP1Res, addTierUnit);
        if (p1RespMins >= p1ResMins) {
            setAddModalError("For P1 - Critical: Target Response time must be smaller than Resolution time.");
            setModalSubTab("timers");
            return false;
        }
        const p2RespMins = toMinutes(tierP2Resp, addTierUnit);
        const p2ResMins = toMinutes(tierP2Res, addTierUnit);
        if (p2RespMins >= p2ResMins) {
            setAddModalError("For P2 - High: Target Response time must be smaller than Resolution time.");
            setModalSubTab("timers");
            return false;
        }
        const p3RespMins = toMinutes(tierP3Resp, addTierUnit);
        const p3ResMins = toMinutes(tierP3Res, addTierUnit);
        if (p3RespMins >= p3ResMins) {
            setAddModalError("For P3 - Moderate: Target Response time must be smaller than Resolution time.");
            setModalSubTab("timers");
            return false;
        }
        const p4RespMins = toMinutes(tierP4Resp, addTierUnit);
        const p4ResMins = toMinutes(tierP4Res, addTierUnit);
        if (p4RespMins >= p4ResMins) {
            setAddModalError("For P4 - Low: Target Response time must be smaller than Resolution time.");
            setModalSubTab("timers");
            return false;
        }
        return true;
    };

    const validateAddTierSchedule = (): boolean => {
        if (!validateAddTierTimers()) return false;
        if (!newTierBhMode) {
            setAddModalError("Please select a Coverage Mode in 'Business Hours & Schedule'.");
            setModalSubTab("schedule");
            return false;
        }
        if (!newTierTimezone) {
            setAddModalError("Please select an Operating Timezone in 'Business Hours & Schedule'.");
            setModalSubTab("schedule");
            return false;
        }
        if (!newTierBhText.trim()) {
            setAddModalError("Please enter Business Hours Schedule Text in 'Business Hours & Schedule'.");
            setModalSubTab("schedule");
            return false;
        }
        return true;
    };

    const handleAddTier = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!validateAddTierTimers()) return;
        if (!validateAddTierSchedule()) return;
        if (!newTierReopenBehavior) {
            setAddModalError("Please select a Reopen SLA Timer Policy in 'Reopen & Routing Governance'.");
            setModalSubTab("reopen");
            return;
        }
        if (newTierAutoCloseDays === "") {
            setAddModalError("Please enter Max Reopen & Auto-Close Window in 'Reopen & Routing Governance'.");
            setModalSubTab("reopen");
            return;
        }

        const targetCustId = (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal")
            ? selectedCustomerId
            : (isCustomerScope ? user?.customer_id : undefined);

        const autoCloseCalc = toHoursAndDays(newTierAutoCloseDays, newTierAutoCloseUnit);

        try {
            await bulkUpsertSLA.mutateAsync({
                name: newTierName.trim(),
                tier_name: newTierName.trim(),
                description: newTierDesc || "Custom SLA Target Tier",
                items: [
                    { name: `${newTierName.trim()} - P1`, description: newTierDesc, priority: "P1 - Critical", response_time_minutes: Math.max(1, toMinutes(tierP1Resp, addTierUnit)), resolution_time_minutes: Math.max(1, toMinutes(tierP1Res, addTierUnit)) },
                    { name: `${newTierName.trim()} - P2`, description: newTierDesc, priority: "P2 - High", response_time_minutes: Math.max(1, toMinutes(tierP2Resp, addTierUnit)), resolution_time_minutes: Math.max(1, toMinutes(tierP2Res, addTierUnit)) },
                    { name: `${newTierName.trim()} - P3`, description: newTierDesc, priority: "P3 - Moderate", response_time_minutes: Math.max(1, toMinutes(tierP3Resp, addTierUnit)), resolution_time_minutes: Math.max(1, toMinutes(tierP3Res, addTierUnit)) },
                    { name: `${newTierName.trim()} - P4`, description: newTierDesc, priority: "P4 - Low", response_time_minutes: Math.max(1, toMinutes(tierP4Resp, addTierUnit)), resolution_time_minutes: Math.max(1, toMinutes(tierP4Res, addTierUnit)) },
                ],
                business_hours_mode: newTierBhMode,
                business_hours_text: newTierBhText.trim(),
                reopen_window_hours: autoCloseCalc.reopenWindowHours,
                reopen_window_unit: newTierAutoCloseUnit,
                reopen_timer_behavior: newTierReopenBehavior,
                reopen_assignment_route: newTierReopenRoute,
                auto_close_days: autoCloseCalc.autoCloseDays,
                customer_id: targetCustId,
            });

            handleCloseAddTierModal();
        } catch (err: any) {
            console.error("Failed to save SLA tier to database:", err);
            const errMsg = err?.response?.data?.detail || err?.message || "Failed to save SLA tier to database.";
            setAddModalError(errMsg);
        }
    };


    return (
        <div className="space-y-6 w-full pb-16">
            {/* HEADER */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
                <div>
                    <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
                        Enterprise SLA Management Center
                    </h1>
                    <p className="mt-1 text-[14px] text-[#69666D]">
                        Unified SLA hub: configure SLA target tiers, priority targets, and real-time SLA performance streams.
                    </p>
                </div>

                {/* Top Right: Configured SLA Tiers Badge (MSP only) */}
                {!isCustomerScope && (
                    <div className="flex items-center gap-2">
                        <div
                            className="inline-flex items-center gap-2 rounded-lg bg-[#1B45A8] px-4 py-2 text-xs font-extrabold text-white shadow-xs cursor-default select-none"
                        >
                            <ShieldCheck className="h-4 w-4" /> Configured SLA Tiers ({slaTiers.length})
                        </div>
                    </div>
                )}
            </div>

            {/* Top Navigation Tabs: Incident SLA vs Problem SLA */}
            <div className="flex items-center gap-2 border-b border-slate-200">
                <button
                    type="button"
                    onClick={() => setMainSlaTab("incident")}
                    className={`inline-flex items-center gap-2 py-3 px-5 text-sm font-bold border-b-2 transition cursor-pointer -mb-px ${
                        mainSlaTab === "incident"
                            ? "border-[#1B45A8] text-[#1B45A8] bg-blue-50/50"
                            : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
                    }`}
                >
                    <Layers className="h-4 w-4" />
                    <span>Incident SLA</span>
                    <span className={`px-2 py-0.5 text-xs font-bold rounded-lg ${
                        mainSlaTab === "incident" ? "bg-blue-100 text-[#1B45A8]" : "bg-slate-100 text-slate-600"
                    }`}>
                        {slaTiers.length} Tiers
                    </span>
                </button>
                {/* Problem SLA Tab hidden */}
            </div>

            {mainSlaTab === "incident" ? (
                <>

            {/* TAB 1: CONFIGURED SLA TIERS */}
            {activeTab === "tiers" && (
                <div className="space-y-6">
                    {/* MSP Internal SLA Configuration Card */}
                    {!isCustomerScope && (
                        <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-xs space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
                                <div className="flex items-center gap-3">
                                    <Layers className="h-6 w-6 text-[#1B45A8] shrink-0" />
                                    <div>
                                        <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                                            MSP Internal Team SLA Configuration
                                            <span className="text-[13px] font-extrabold px-2 py-0.5 rounded-md bg-blue-100 text-[#1B45A8]">MSP Internal Scope</span>
                                        </h3>
                                        <p className="text-[13px] text-slate-500 mt-0.5">
                                            Configure the independent SLA policy enforced on internal MSP incidents (incidents with no customer selected).
                                        </p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                    <span className="text-[13px] font-bold text-slate-600">Internal SLA:</span>
                                    <select
                                        value={internalSlaConfig?.internal_sla_tier || "None"}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            updateInternalSla.mutate({ internal_sla_tier: val === "None" ? null : val });
                                        }}
                                        disabled={updateInternalSla.isPending}
                                        className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-[13px] font-extrabold text-slate-900 focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] cursor-pointer shadow-xs"
                                    >
                                        <option value="None">None (No SLA for Internal Incidents)</option>
                                        {slaTiers.map((t) => (
                                            <option key={t.id} value={t.name}>{t.name}</option>
                                        ))}
                                    </select>
                                    {updateInternalSla.isPending && (
                                        <RefreshCw className="h-4 w-4 text-blue-600 animate-spin" />
                                    )}
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[13px]">
                                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/70">
                                    <span className="text-slate-500 font-bold block text-[15px]">Internal SLA Status</span>
                                    <span className="font-extrabold text-slate-800 mt-0.5 block text-[13px]">
                                        {internalSlaConfig?.internal_sla_tier && internalSlaConfig.internal_sla_tier !== "None"
                                            ? `Enforcing '${internalSlaConfig.internal_sla_tier}' targets on MSP internal incidents.`
                                            : "No SLA policy (Timers inactive / SLA: None)."}
                                    </span>
                                </div>
                                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/70">
                                    <span className="text-slate-500 font-bold block text-[15px]">Customer Independence</span>
                                    <span className="font-extrabold text-slate-800 mt-0.5 block text-[13px]">
                                        Customer incidents independently use their own assigned customer SLA policy.
                                    </span>
                                </div>
                                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/70">
                                    <span className="text-slate-500 font-bold block text-[15px]">Timer Resolution</span>
                                    <span className="font-extrabold text-slate-800 mt-0.5 block text-[13px]">
                                        {internalSlaConfig?.internal_sla_tier && internalSlaConfig.internal_sla_tier !== "None"
                                            ? "P1 / P2 / P3 / P4 response & resolution countdowns active."
                                            : "No deadlines or breach tracking applied."}
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    {!isCustomerScope && (
                        <div className="flex items-center justify-between bg-slate-50 p-4 rounded-lg border border-slate-200">
                            <div>
                                <h3 className="font-extrabold text-slate-900 text-[15px]">Multi-Tier SLA Service Target Templates</h3>
                                <p className="text-[13px] text-slate-500 mt-0.5">Configure response and resolution targets for your customer SLA tiers.</p>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={handleOpenAddTierModal}
                                    className="px-3.5 py-2 rounded-lg bg-[#1B45A8] text-white font-extrabold text-[13px] hover:bg-brand-700 cursor-pointer shadow-xs flex items-center gap-1.5"
                                >
                                    <Plus className="h-4 w-4" /> Add SLA Tier
                                </button>
                            </div>
                        </div>
                    )}

                    {slaTiers.length === 0 ? (
                        <div className="bg-white p-12 rounded-lg border border-dashed border-slate-300 text-center space-y-3">
                            <ShieldCheck className="h-12 w-12 text-slate-300 mx-auto" />
                            <h4 className="font-extrabold text-slate-900 text-[15px]">No SLA Tiers Configured</h4>
                            <p className="text-[13px] text-slate-500 max-w-md mx-auto">
                                No SLA target tiers are currently defined. Click <strong>+ Add SLA Tier</strong> below to manually create your custom SLA tiers.
                            </p>
                            <button
                                onClick={handleOpenAddTierModal}
                                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B45A8] text-white font-extrabold text-[13px] hover:bg-brand-700 transition cursor-pointer shadow-xs"
                            >
                                <Plus className="h-4 w-4" /> Add SLA Tier
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className={isCustomerScope ? "grid grid-cols-1 gap-5 max-w-3xl min-w-0" : "grid grid-cols-1 md:grid-cols-2 gap-5 min-w-0"}>
                                {displayedTiers.map((tier) => (
                                    <div key={tier.id} className="bg-white rounded-lg border border-slate-200 p-5 shadow-xs flex flex-col justify-between min-w-0 hover:border-slate-300 transition space-y-4">
                                        <div className="space-y-4">
                                            <div className="flex items-center justify-between border-b border-slate-100 pb-3 gap-3 min-w-0">
                                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                                    <Layers className="h-6 w-6 text-[#1B45A8] shrink-0" />
                                                    <div className="min-w-0 flex-1">
                                                        <h3 className="font-extrabold text-slate-900 text-[15px] truncate" title={tier.name}>
                                                            {tier.name || "SLA Policy"}
                                                        </h3>
                                                        {tier.description && (
                                                            <p className="text-[13px] text-slate-500 mt-0.5 truncate" title={tier.description}>
                                                                {tier.description}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <button
                                                        onClick={() => handleStartEditTier(tier)}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-[#1B45A8] font-extrabold text-[13px] hover:bg-blue-100 border border-blue-200 transition cursor-pointer shrink-0 whitespace-nowrap"
                                                        title="Edit SLA Policy targets, business hours & reopen policy"
                                                    >
                                                        <Edit2 className="h-3.5 w-3.5 text-[#1B45A8] shrink-0" />
                                                        <span className="whitespace-nowrap">{isCustomerScope ? "Edit SLA Policy" : "Edit Tier"}</span>
                                                    </button>
                                                    {!isCustomerScope && (
                                                        <button
                                                            onClick={() => handleDeleteTier(tier.name, tier.customer_id)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                                                            title="Delete SLA tier"
                                                        >
                                                            <Trash2 className="h-4 w-4" />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Business Hours & Operational Schedule Badge */}
                                            <div className="bg-slate-50 p-3 rounded-lg border border-slate-100 flex items-center justify-between text-[13px] font-semibold gap-2 min-w-0">
                                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                                    <Clock className="h-4 w-4 text-[#1B45A8] shrink-0" />
                                                    <div className="min-w-0 flex-1">
                                                        <span className="text-[11px] text-slate-400 font-bold uppercase block">Business Hours Schedule</span>
                                                        <span
                                                            className="text-slate-900 font-extrabold text-[13px] block truncate"
                                                            title={tier.businessHours?.scheduleText || "24x7 Continuous Calendar Hours (365 Days / 24 Hours)"}
                                                        >
                                                            {tier.businessHours?.scheduleText || "24x7 Continuous Calendar Hours (365 Days / 24 Hours)"}
                                                        </span>
                                                    </div>
                                                </div>
                                                <span className="px-2.5 py-0.5 rounded-md text-[13px] font-extrabold bg-blue-50 text-[#1B45A8] border border-blue-200 shrink-0 whitespace-nowrap">
                                                    {tier.businessHours?.mode === "24x7" ? "24x7 Coverage" : "Business Hours"}
                                                </span>
                                            </div>

                                            {/* 4-Priority Table */}
                                            <div className="border border-slate-200 rounded-lg overflow-x-auto text-[13px] min-w-0">
                                                <table className="w-full text-left min-w-[280px]">
                                                    <thead className="bg-slate-50 text-slate-500 font-extrabold uppercase text-[13px]">
                                                        <tr>
                                                            <th className="p-2.5">Priority Level</th>
                                                            <th className="p-2.5">Target Response</th>
                                                            <th className="p-2.5">Target Resolution</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100 font-bold text-slate-800">
                                                        <tr>
                                                            <td className="p-2.5 text-[#153784]"><span className="px-2 py-0.5 rounded-md bg-[#EEF6FD] text-[#153784] border border-[#CFE3F6] text-[13px] font-extrabold">P1 - Critical</span></td>
                                                            <td className="p-2.5 text-[13px]">{formatMins(tier.p1.respMins)}</td>
                                                            <td className="p-2.5 text-[13px]">{formatMins(tier.p1.resMins)}</td>
                                                        </tr>
                                                        <tr>
                                                            <td className="p-2.5 text-[#2356C7]"><span className="px-2 py-0.5 rounded-md bg-[#EEF6FD] text-[#2356C7] border border-[#CFE3F6] text-[13px] font-extrabold">P2 - High</span></td>
                                                            <td className="p-2.5 text-[13px]">{formatMins(tier.p2.respMins)}</td>
                                                            <td className="p-2.5 text-[13px]">{formatMins(tier.p2.resMins)}</td>
                                                        </tr>
                                                        <tr>
                                                            <td className="p-2.5 text-[#459BDF]"><span className="px-2 py-0.5 rounded-md bg-[#EEF6FD] text-[#459BDF] border border-[#CFE3F6] text-[13px] font-extrabold">P3 - Moderate</span></td>
                                                            <td className="p-2.5 text-[13px]">{formatMins(tier.p3.respMins)}</td>
                                                            <td className="p-2.5 text-[13px]">{formatMins(tier.p3.resMins)}</td>
                                                        </tr>
                                                        <tr>
                                                            <td className="p-2.5 text-slate-600"><span className="px-2 py-0.5 rounded-md bg-[#F7FAFD] text-slate-700 border border-[#E3EAF1] text-[13px] font-extrabold">P4 - Low</span></td>
                                                            <td className="p-2.5 text-[13px]">{formatMins(tier.p4.respMins)}</td>
                                                            <td className="p-2.5 text-[13px]">{formatMins(tier.p4.resMins)}</td>
                                                        </tr>
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>

                                        {/* SLA Reopen Policy Footer */}
                                        <div className="bg-slate-50 p-3 rounded-lg border border-slate-100 text-[13px] space-y-1 mt-auto">
                                            <div className="flex items-center justify-between font-bold text-slate-800 gap-2 min-w-0">
                                                <span className="flex items-center gap-1.5 text-slate-900 shrink-0">
                                                    Reopen Timer Policy:
                                                </span>
                                                <span className="font-extrabold text-[#1B45A8] bg-[#EEF6FD] px-2 py-0.5 rounded-md border border-[#CFE3F6] text-[13px] truncate">
                                                    {tier.reopenPolicy?.reopenTimerBehavior === "reset"
                                                        ? "Reset Fresh SLA Target"
                                                        : "Resume Previous SLA Timer"}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between text-slate-500 gap-2 min-w-0">
                                                <span className="shrink-0">Max Allowable Reopen Grace Window:</span>
                                                <strong className="text-slate-800 truncate">{formatReopenDisplay(tier.reopenPolicy?.maxReopenWindowHours, tier.reopenPolicy?.autoCloseDays, tier.reopenPolicy?.maxReopenWindowUnit)}</strong>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* Pagination for SLA Tiers: Hidden for Customer Admin */}
                            {!isCustomerScope && totalTiers > 0 && (
                                <div className="border border-slate-200 bg-white rounded-lg px-4 py-2 shadow-2xs">
                                    <PaginationControl
                                        currentPage={tierPage}
                                        totalPages={totalTierPages}
                                        totalCount={totalTiers}
                                        pageSize={tierPageSize}
                                        onPageChange={setTierPage}
                                        onPageSizeChange={(newSize) => {
                                            setTierPageSize(newSize);
                                            setTierPage(1);
                                        }}
                                        pageSizeOptions={[10, 20, 50]}
                                        itemLabel="records"
                                    />
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}




            {/* MODAL: ADD SLA TIER */}
            {isTierModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-lg max-w-lg w-full shadow-2xl border border-slate-200 my-auto flex flex-col max-h-[85vh] sm:max-h-[82vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                        {/* Compact Header */}
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 bg-white shrink-0">
                            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                                <Plus className="h-4 w-4 text-[#1B45A8]" /> Add Custom SLA Service Target Tier
                            </h2>
                            <button onClick={handleCloseAddTierModal} className="text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-md hover:bg-slate-100 transition">
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {/* Compact Sub-tabs */}
                        <div className="shrink-0 px-4 py-2 border-b border-slate-100 bg-white">
                            <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
                                <button
                                    type="button"
                                    onClick={() => setModalSubTab("timers")}
                                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition shrink-0 cursor-pointer ${modalSubTab === "timers"
                                        ? "bg-[#1B45A8] text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                >
                                    <Clock className="h-3.5 w-3.5" /> 1. SLA Timers & Targets
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (validateAddTierTimers()) {
                                            setModalSubTab("schedule");
                                        }
                                    }}
                                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition shrink-0 cursor-pointer ${modalSubTab === "schedule"
                                        ? "bg-[#1B45A8] text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                >
                                    <Calendar className="h-3.5 w-3.5" /> 2. Business Hours & Schedule
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (validateAddTierSchedule()) {
                                            setModalSubTab("reopen");
                                        }
                                    }}
                                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition shrink-0 cursor-pointer ${modalSubTab === "reopen"
                                        ? "bg-[#1B45A8] text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                >
                                    <RefreshCw className="h-3.5 w-3.5" /> 3. Reopen & Routing Governance
                                </button>
                            </div>

                            {addModalError && (
                                <div className="flex items-center gap-2 p-2 mt-1.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-xs font-bold animate-in fade-in duration-200">
                                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                                    <span className="flex-1">{addModalError}</span>
                                    <button
                                        type="button"
                                        onClick={() => setAddModalError(null)}
                                        className="text-red-400 hover:text-red-700 p-0.5 rounded cursor-pointer"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Scrollable Form Body */}
                        <form onSubmit={handleAddTier} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-xs font-semibold text-slate-700">
                                {/* TAB 1: SLA TIMERS & TARGETS */}
                                {modalSubTab === "timers" && (
                                    <div className="space-y-3">
                                        <div className="grid grid-cols-2 gap-2.5">
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">SLA Tier Name *</label>
                                                <input
                                                    type="text"
                                                    required
                                                    maxLength={20}
                                                    value={newTierName}
                                                    onChange={(e) => setNewTierName(e.target.value.slice(0, 20))}
                                                    placeholder="e.g. Diamond VIP Tier"
                                                    className="w-full h-8 px-2.5 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                />
                                            </div>
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Description <span className="text-red-500 ml-0.5">*</span></label>
                                                <input
                                                    type="text"
                                                    required
                                                    maxLength={50}
                                                    value={newTierDesc}
                                                    onChange={(e) => setNewTierDesc(e.target.value.slice(0, 50))}
                                                    placeholder="e.g. Ultra Low Latency Executive SLA"
                                                    className="w-full h-8 px-2.5 py-1 rounded-md border border-slate-300 text-xs bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                />
                                            </div>
                                        </div>

                                        <div className="space-y-1.5 border border-slate-200 rounded-lg p-2.5 bg-slate-50/50">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                                <span className="font-extrabold text-slate-900 text-xs block">
                                                    Priority Target Timers (Response &amp; Resolution) <span className="text-red-500 ml-0.5">*</span>:
                                                </span>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[10px] text-blue-700 font-semibold bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                                                        Response &lt; Resolution (e.g. 10m &amp; 20m or 15m &amp; 2d)
                                                    </span>
                                                    <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded px-2 py-0.5 shadow-2xs">
                                                        <span className="text-[10px] font-bold text-slate-600 uppercase">Unit:</span>
                                                        <select
                                                            value={addTierUnit}
                                                            onChange={(e) => handleAddTierUnitChange(e.target.value as TimeUnit)}
                                                            aria-label="Target Timers Unit"
                                                            className="h-5 text-[10.5px] font-bold bg-transparent text-slate-700 focus:outline-none cursor-pointer"
                                                        >
                                                            <option value="mins">Minutes</option>
                                                            <option value="hrs">Hours</option>
                                                            <option value="days">Days</option>
                                                        </select>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Column Headers with Single Unit Above */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                <span>Priority Level</span>
                                                <div className="flex items-center justify-center bg-slate-100/90 py-1 px-1.5 rounded border border-slate-200">
                                                    <span className="truncate">Response Time ({addTierUnit.toUpperCase()})</span>
                                                </div>
                                                <div className="flex items-center justify-center bg-slate-100/90 py-1 px-1.5 rounded border border-slate-200">
                                                    <span className="truncate">Resolution Time ({addTierUnit.toUpperCase()})</span>
                                                </div>
                                            </div>

                                            {/* P1 */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 bg-red-50/80 p-1.5 rounded-md border border-red-100">
                                                <span className="font-bold text-red-800 text-xs">P1 - Critical</span>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={tierP1Resp}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setTierP1Resp(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${addTierUnit === "mins" ? "10" : addTierUnit === "hrs" ? "0.5" : "0.1"}`}
                                                        title={`Target Response Time (${addTierUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {addTierUnit}
                                                    </span>
                                                </div>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={tierP1Res}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setTierP1Res(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${addTierUnit === "mins" ? "20" : addTierUnit === "hrs" ? "1" : "0.5"}`}
                                                        title={`Target Resolution Time (${addTierUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {addTierUnit}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* P2 */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 bg-[#EEF6FD]/80 p-1.5 rounded-md border border-[#CFE3F6]">
                                                <span className="font-bold text-[#2356C7] text-xs">P2 - High</span>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={tierP2Resp}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setTierP2Resp(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${addTierUnit === "mins" ? "30" : addTierUnit === "hrs" ? "1" : "0.2"}`}
                                                        title={`Target Response Time (${addTierUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {addTierUnit}
                                                    </span>
                                                </div>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={tierP2Res}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setTierP2Res(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${addTierUnit === "mins" ? "40" : addTierUnit === "hrs" ? "2" : "0.5"}`}
                                                        title={`Target Resolution Time (${addTierUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {addTierUnit}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* P3 */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 bg-blue-50/80 p-1.5 rounded-md border border-blue-100">
                                                <span className="font-bold text-blue-800 text-xs">P3 - Moderate</span>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={tierP3Resp}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setTierP3Resp(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${addTierUnit === "mins" ? "45" : addTierUnit === "hrs" ? "2" : "0.5"}`}
                                                        title={`Target Response Time (${addTierUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {addTierUnit}
                                                    </span>
                                                </div>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={tierP3Res}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setTierP3Res(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${addTierUnit === "mins" ? "50" : addTierUnit === "hrs" ? "4" : "1"}`}
                                                        title={`Target Resolution Time (${addTierUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {addTierUnit}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* P4 */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 bg-slate-100 p-1.5 rounded-md border border-slate-200">
                                                <span className="font-bold text-slate-700 text-xs">P4 - Low</span>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={tierP4Resp}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setTierP4Resp(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${addTierUnit === "mins" ? "20" : addTierUnit === "hrs" ? "3" : "0.5"}`}
                                                        title={`Target Response Time (${addTierUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {addTierUnit}
                                                    </span>
                                                </div>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={tierP4Res}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setTierP4Res(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${addTierUnit === "mins" ? "30" : addTierUnit === "hrs" ? "8" : "2"}`}
                                                        title={`Target Resolution Time (${addTierUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {addTierUnit}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* TAB 2: BUSINESS HOURS & SCHEDULE */}
                                {modalSubTab === "schedule" && (
                                    <div className="space-y-3">
                                        <div className="grid grid-cols-2 gap-2.5">
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Coverage Mode <span className="text-red-500 ml-0.5">*</span></label>
                                                <select
                                                    value={newTierBhMode}
                                                    onChange={(e) => {
                                                        const m = e.target.value as "24x7" | "8x5" | "";
                                                        setNewTierBhMode(m);
                                                        generateNewScheduleText(m, newWorkDays, newStartTime, newEndTime, newTierTimezone);
                                                    }}
                                                    className="w-full h-8 px-2 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                >
                                                    <option value="">Select Coverage Mode</option>
                                                    <option value="24x7">24x7 Continuous Calendar Coverage (365 Days)</option>
                                                    <option value="8x5">Custom / Business Hours (Custom Days & Timings)</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Operating Timezone <span className="text-red-500 ml-0.5">*</span></label>
                                                <select
                                                    value={newTierTimezone}
                                                    onChange={(e) => {
                                                        const tz = e.target.value;
                                                        setNewTierTimezone(tz);
                                                        generateNewScheduleText(newTierBhMode, newWorkDays, newStartTime, newEndTime, tz);
                                                    }}
                                                    className="w-full h-8 px-2 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                >
                                                    <option value="">Select Operating Timezone</option>
                                                    <option value="IST (+5:30)">India Standard Time (IST / UTC+5:30)</option>
                                                    <option value="UTC (+0:00)">Universal Coordinated Time (UTC)</option>
                                                    <option value="EST (-5:00)">Eastern Standard Time (EST / UTC-5:00)</option>
                                                    <option value="PST (-8:00)">Pacific Standard Time (PST / UTC-8:00)</option>
                                                    <option value="CST (-6:00)">Central Standard Time (CST / UTC-6:00)</option>
                                                    <option value="GMT (+0:00)">Greenwich Mean Time (GMT / UTC+0:00)</option>
                                                </select>
                                            </div>
                                        </div>

                                        {newTierBhMode === "8x5" && (
                                            <div className="space-y-2.5 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                                                <div>
                                                    <label className="block mb-1 font-bold text-slate-900 text-xs">
                                                        Select Operating Working Days <span className="text-red-500 ml-0.5">*</span>:
                                                    </label>
                                                    <div className="flex flex-wrap gap-1">
                                                        {ALL_DAYS.map((day) => {
                                                            const isSelected = newWorkDays.includes(day);
                                                            return (
                                                                <button
                                                                    key={day}
                                                                    type="button"
                                                                    onClick={() => toggleNewWorkDay(day)}
                                                                    className={`px-2 py-1 rounded-md text-xs font-bold transition cursor-pointer ${isSelected
                                                                        ? "bg-[#1B45A8] text-white shadow-xs"
                                                                        : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                                                                        }`}
                                                                >
                                                                    {day}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-slate-200/80">
                                                    <div>
                                                        <label className="block mb-0.5 font-bold text-slate-900 text-xs">Shift Start Time <span className="text-red-500 ml-0.5">*</span></label>
                                                        <input
                                                            type="time"
                                                            value={newStartTime}
                                                            onChange={(e) => {
                                                                const st = e.target.value;
                                                                setNewStartTime(st);
                                                                generateNewScheduleText(newTierBhMode, newWorkDays, st, newEndTime, newTierTimezone);
                                                            }}
                                                            className="w-full h-7 px-2 py-0.5 rounded border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block mb-0.5 font-bold text-slate-900 text-xs">Shift End Time <span className="text-red-500 ml-0.5">*</span></label>
                                                        <input
                                                            type="time"
                                                            value={newEndTime}
                                                            onChange={(e) => {
                                                                const et = e.target.value;
                                                                setNewEndTime(et);
                                                                generateNewScheduleText(newTierBhMode, newWorkDays, newStartTime, et, newTierTimezone);
                                                            }}
                                                            className="w-full h-7 px-2 py-0.5 rounded border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        <div>
                                            <label className="block mb-1 font-bold text-slate-900 text-xs">Business Hours Schedule Text <span className="text-red-500 ml-0.5">*</span></label>
                                            <input
                                                type="text"
                                                value={newTierBhText}
                                                onChange={(e) => setNewTierBhText(e.target.value)}
                                                placeholder="e.g. 24x7 Continuous Calendar Hours (365 Days / 24 Hours)"
                                                className="w-full h-8 px-2.5 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                            />
                                            <p className="text-[10.5px] text-slate-500 mt-0.5">Human readable schedule displayed on customer contracts and service level badges.</p>
                                        </div>
                                    </div>
                                )}

                                {/* TAB 3: REOPEN & AUTO-CLOSE GOVERNANCE */}
                                {modalSubTab === "reopen" && (
                                    <div className="space-y-3 bg-slate-50/70 p-3 rounded-lg border border-slate-200">
                                        <div>
                                            <label className="block mb-1 font-bold text-slate-900 text-xs">
                                                Max Reopen &amp; Auto-Close Window <span className="text-red-500 ml-0.5">*</span>
                                            </label>
                                            <div className="flex items-center rounded-md border border-slate-300 bg-white overflow-hidden focus-within:border-[#1B45A8] focus-within:ring-1 focus-within:ring-[#1B45A8]">
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max={newTierAutoCloseUnit === "days" ? 30 : newTierAutoCloseUnit === "hrs" ? 720 : 43200}
                                                    value={newTierAutoCloseDays}
                                                    onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                    onWheel={(e) => (e.target as HTMLElement).blur()}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        if (val === "") {
                                                            setNewTierAutoCloseDays("");
                                                            setNewTierReopenWindow("");
                                                        } else {
                                                            const num = parseInt(val, 10);
                                                            const safeNum = isNaN(num) ? "" : Math.max(1, num);
                                                            setNewTierAutoCloseDays(safeNum);
                                                            const calc = toHoursAndDays(safeNum, newTierAutoCloseUnit);
                                                            setNewTierReopenWindow(calc.reopenWindowHours);
                                                        }
                                                    }}
                                                    placeholder="e.g. 2"
                                                    className="w-full h-8 px-2.5 py-1 text-xs font-bold bg-white focus:outline-none min-w-0"
                                                />
                                                <select
                                                    value={newTierAutoCloseUnit}
                                                    onChange={(e) => {
                                                        const nextUnit = e.target.value as "days" | "hrs" | "mins";
                                                        const nextVal = convertAutoCloseUnit(newTierAutoCloseDays, newTierAutoCloseUnit, nextUnit);
                                                        setNewTierAutoCloseUnit(nextUnit);
                                                        setNewTierAutoCloseDays(nextVal);
                                                        if (nextVal !== "") {
                                                            const calc = toHoursAndDays(nextVal, nextUnit);
                                                            setNewTierReopenWindow(calc.reopenWindowHours);
                                                        }
                                                    }}
                                                    className="h-8 px-2 text-xs font-bold bg-slate-50 border-l border-slate-200 text-slate-700 focus:outline-none cursor-pointer shrink-0"
                                                >
                                                    <option value="days">Days</option>
                                                    <option value="hrs">Hours</option>
                                                    <option value="mins">Minutes</option>
                                                </select>
                                            </div>
                                            <p className="text-[10.5px] text-slate-500 mt-0.5">
                                                {formatAutoCloseHelperText(newTierAutoCloseDays, newTierAutoCloseUnit)}
                                            </p>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2.5">
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Reopen SLA Timer Policy <span className="text-red-500 ml-0.5">*</span></label>
                                                <select
                                                    value={newTierReopenBehavior === "grace" ? "resume" : newTierReopenBehavior}
                                                    onChange={(e) => setNewTierReopenBehavior(e.target.value as "resume" | "reset" | "")}
                                                    className="w-full h-8 px-2 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                >
                                                    <option value="">Select Policy</option>
                                                    <option value="resume">Resume Previous SLA Counter</option>
                                                    <option value="reset">Reset & Start Fresh SLA Clock</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Reopen Assignment Policy <span className="text-red-500 ml-0.5">*</span></label>
                                                <select
                                                    value={newTierReopenRoute}
                                                    onChange={(e) => setNewTierReopenRoute(e.target.value)}
                                                    className="w-full h-8 px-2 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                >
                                                    <option value="">Select Policy</option>
                                                    <option value="previous_engineer">Reassign to Previous Engineer</option>
                                                    <option value="group_queue">Route to Group Queue</option>
                                                    <option value="manager_queue">Route to Manager Queue</option>
                                                </select>
                                            </div>
                                        </div>
                                        <p className="text-[10.5px] text-slate-500">Defines automated incident routing when a customer reopens a resolved incident.</p>

                                        <div className="p-2 bg-[#EEF6FD] rounded border border-[#CFE3F6] text-[10.5px] text-slate-700">
                                            <span className="font-bold text-[#1B45A8]">Auto-Close Rule: </span>
                                            {formatAutoCloseRuleText(newTierAutoCloseDays, newTierAutoCloseUnit)}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Compact Fixed Footer */}
                            <div className="shrink-0 px-4 py-2.5 flex justify-between items-center border-t border-slate-100 bg-slate-50/90 rounded-b-xl">
                                <div>
                                    {modalSubTab === "schedule" && (
                                        <button
                                            type="button"
                                            onClick={() => setModalSubTab("timers")}
                                            className="px-3 py-1.5 rounded-md bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 cursor-pointer"
                                        >
                                            &larr; Previous: SLA Timers
                                        </button>
                                    )}
                                    {modalSubTab === "reopen" && (
                                        <button
                                            type="button"
                                            onClick={() => setModalSubTab("schedule")}
                                            className="px-3 py-1.5 rounded-md bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 cursor-pointer"
                                        >
                                            &larr; Previous: Business Hours
                                        </button>
                                    )}
                                </div>

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handleCloseAddTierModal}
                                        className="px-3 py-1.5 rounded-md border border-slate-300 font-bold text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    {modalSubTab === "timers" && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (validateAddTierTimers()) {
                                                    setModalSubTab("schedule");
                                                }
                                            }}
                                            className="px-3.5 py-1.5 rounded-md bg-blue-50 text-[#1B45A8] border border-blue-200 font-extrabold text-xs hover:bg-blue-100 cursor-pointer shadow-xs"
                                        >
                                            Next: Business Hours &rarr;
                                        </button>
                                    )}
                                    {modalSubTab === "schedule" && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (validateAddTierSchedule()) {
                                                    setModalSubTab("reopen");
                                                }
                                            }}
                                            className="px-3.5 py-1.5 rounded-md bg-blue-50 text-[#1B45A8] border border-blue-200 font-extrabold text-xs hover:bg-blue-100 cursor-pointer shadow-xs"
                                        >
                                            Next: Reopen Governance &rarr;
                                        </button>
                                    )}
                                    {modalSubTab === "reopen" && (
                                        <button
                                            type="submit"
                                            className="px-4 py-1.5 rounded-md bg-[#1B45A8] text-white font-extrabold text-xs hover:bg-brand-700 cursor-pointer shadow-xs"
                                        >
                                            Complete & Create SLA Tier
                                        </button>
                                    )}
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* EDIT SLA TIER MODAL */}
            {editingTier && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-lg max-w-lg w-full shadow-2xl border border-slate-200 my-auto flex flex-col max-h-[85vh] sm:max-h-[82vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                        {/* Compact Header */}
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 bg-white shrink-0">
                            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                                <Edit2 className="h-4 w-4 text-[#1B45A8]" /> Edit SLA Service Target Tier ({editingTier.name})
                            </h3>
                            <button
                                onClick={() => setEditingTier(null)}
                                className="p-1 rounded-md hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition cursor-pointer"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {/* Compact Sub-tabs */}
                        <div className="shrink-0 px-4 py-2 border-b border-slate-100 bg-white">
                            <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
                                <button
                                    type="button"
                                    onClick={() => setModalSubTab("timers")}
                                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition shrink-0 cursor-pointer ${modalSubTab === "timers"
                                        ? "bg-[#1B45A8] text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                >
                                    <Clock className="h-3.5 w-3.5" /> 1. SLA Timers & Targets
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (validateEditTierTimers()) {
                                            setModalSubTab("schedule");
                                        }
                                    }}
                                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition shrink-0 cursor-pointer ${modalSubTab === "schedule"
                                        ? "bg-[#1B45A8] text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                >
                                    <Calendar className="h-3.5 w-3.5" /> 2. Business Hours & Schedule
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (validateEditTierSchedule()) {
                                            setModalSubTab("reopen");
                                        }
                                    }}
                                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition shrink-0 cursor-pointer ${modalSubTab === "reopen"
                                        ? "bg-[#1B45A8] text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                >
                                    <RefreshCw className="h-3.5 w-3.5" /> 3. Reopen & Routing Governance
                                </button>
                            </div>

                            {editModalError && (
                                <div className="flex items-center gap-2 p-2 mt-1.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-xs font-bold animate-in fade-in duration-200">
                                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                                    <span className="flex-1">{editModalError}</span>
                                    <button
                                        type="button"
                                        onClick={() => setEditModalError(null)}
                                        className="text-red-400 hover:text-red-700 p-0.5 rounded cursor-pointer"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Scrollable Form Body */}
                        <form onSubmit={handleSaveEditedTier} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-xs font-semibold text-slate-700">
                                {/* TAB 1: SLA TIMERS & TARGETS */}
                                {modalSubTab === "timers" && (
                                    <div className="space-y-3">
                                        <div className="grid grid-cols-2 gap-2.5">
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">SLA Tier Name <span className="text-red-500 ml-0.5">*</span></label>
                                                <input
                                                    type="text"
                                                    required
                                                    maxLength={20}
                                                    value={editTierName}
                                                    onChange={(e) => setEditTierName(e.target.value.slice(0, 20))}
                                                    className="w-full h-8 px-2.5 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                />
                                            </div>
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Tier Description <span className="text-red-500 ml-0.5">*</span></label>
                                                <input
                                                    type="text"
                                                    required
                                                    maxLength={50}
                                                    value={editTierDesc}
                                                    onChange={(e) => setEditTierDesc(e.target.value.slice(0, 50))}
                                                    className="w-full h-8 px-2.5 py-1 rounded-md border border-slate-300 text-xs bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                />
                                            </div>
                                        </div>

                                        <div className="space-y-1.5 border border-slate-200 rounded-lg p-2.5 bg-slate-50/50">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                                <span className="font-extrabold text-slate-900 text-xs block">
                                                    Priority Target Timers (Response &amp; Resolution) <span className="text-red-500 ml-0.5">*</span>:
                                                </span>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[10px] text-blue-700 font-semibold bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                                                        Response &lt; Resolution (e.g. 10m &amp; 20m or 15m &amp; 2d)
                                                    </span>
                                                    <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded px-2 py-0.5 shadow-2xs">
                                                        <span className="text-[10px] font-bold text-slate-600 uppercase">Unit:</span>
                                                        <select
                                                            value={editTargetUnit}
                                                            onChange={(e) => handleEditTargetUnitChange(e.target.value as TimeUnit)}
                                                            aria-label="Target Timers Unit"
                                                            className="h-5 text-[10.5px] font-bold bg-transparent text-slate-700 focus:outline-none cursor-pointer"
                                                        >
                                                            <option value="mins">Minutes</option>
                                                            <option value="hrs">Hours</option>
                                                            <option value="days">Days</option>
                                                        </select>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Column Headers with Single Unit Above */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                <span>Priority Level</span>
                                                <div className="flex items-center justify-center bg-slate-100/90 py-1 px-1.5 rounded border border-slate-200">
                                                    <span className="truncate">Response Time ({editTargetUnit.toUpperCase()})</span>
                                                </div>
                                                <div className="flex items-center justify-center bg-slate-100/90 py-1 px-1.5 rounded border border-slate-200">
                                                    <span className="truncate">Resolution Time ({editTargetUnit.toUpperCase()})</span>
                                                </div>
                                            </div>

                                            {/* P1 */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 bg-red-50/80 p-1.5 rounded-md border border-red-100">
                                                <span className="font-bold text-red-800 text-xs">P1 - Critical</span>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={editP1Resp}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditP1Resp(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${editTargetUnit === "mins" ? "15" : editTargetUnit === "hrs" ? "1" : "0.5"}`}
                                                        title={`Target Response Time (${editTargetUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {editTargetUnit}
                                                    </span>
                                                </div>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={editP1Res}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditP1Res(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${editTargetUnit === "mins" ? "120" : editTargetUnit === "hrs" ? "2" : "1"}`}
                                                        title={`Target Resolution Time (${editTargetUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {editTargetUnit}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* P2 */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 bg-[#EEF6FD]/80 p-1.5 rounded-md border border-[#CFE3F6]">
                                                <span className="font-bold text-[#2356C7] text-xs">P2 - High</span>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={editP2Resp}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditP2Resp(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${editTargetUnit === "mins" ? "30" : editTargetUnit === "hrs" ? "1" : "0.2"}`}
                                                        title={`Target Response Time (${editTargetUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {editTargetUnit}
                                                    </span>
                                                </div>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={editP2Res}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditP2Res(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${editTargetUnit === "mins" ? "240" : editTargetUnit === "hrs" ? "4" : "1"}`}
                                                        title={`Target Resolution Time (${editTargetUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {editTargetUnit}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* P3 */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 bg-blue-50/80 p-1.5 rounded-md border border-blue-100">
                                                <span className="font-bold text-blue-800 text-xs">P3 - Moderate</span>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={editP3Resp}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditP3Resp(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${editTargetUnit === "mins" ? "60" : editTargetUnit === "hrs" ? "2" : "0.5"}`}
                                                        title={`Target Response Time (${editTargetUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {editTargetUnit}
                                                    </span>
                                                </div>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={editP3Res}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditP3Res(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${editTargetUnit === "mins" ? "480" : editTargetUnit === "hrs" ? "8" : "2"}`}
                                                        title={`Target Resolution Time (${editTargetUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {editTargetUnit}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* P4 */}
                                            <div className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 bg-slate-100 p-1.5 rounded-md border border-slate-200">
                                                <span className="font-bold text-slate-700 text-xs">P4 - Low</span>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={editP4Resp}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditP4Resp(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${editTargetUnit === "mins" ? "120" : editTargetUnit === "hrs" ? "4" : "1"}`}
                                                        title={`Target Response Time (${editTargetUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {editTargetUnit}
                                                    </span>
                                                </div>
                                                <div className="relative flex items-center">
                                                    <input
                                                        type="number"
                                                        required
                                                        min="0.1"
                                                        step="any"
                                                        value={editP4Res}
                                                        onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                        onWheel={(e) => e.currentTarget.blur()}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditP4Res(val === "" ? "" : parseFloat(val) || 0);
                                                        }}
                                                        placeholder={`e.g. ${editTargetUnit === "mins" ? "1440" : editTargetUnit === "hrs" ? "24" : "3"}`}
                                                        title={`Target Resolution Time (${editTargetUnit})`}
                                                        className="w-full h-7 pl-2 pr-9 text-xs font-bold rounded border border-slate-300 bg-white focus:outline-none focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                    />
                                                    <span className="absolute right-2 text-[10px] font-bold text-slate-400 pointer-events-none select-none uppercase">
                                                        {editTargetUnit}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* TAB 2: BUSINESS HOURS & SCHEDULE */}
                                {modalSubTab === "schedule" && (
                                    <div className="space-y-3">
                                        <div className="grid grid-cols-2 gap-2.5">
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Coverage Mode <span className="text-red-500 ml-0.5">*</span></label>
                                                <select
                                                    value={editTierBhMode}
                                                    onChange={(e) => {
                                                        const m = e.target.value as "24x7" | "8x5";
                                                        setEditTierBhMode(m);
                                                        generateScheduleText(m, editWorkDays, editStartTime, editEndTime, editTierTimezone);
                                                    }}
                                                    className="w-full h-8 px-2 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                >
                                                    <option value="24x7">24x7 Continuous Calendar Coverage (365 Days)</option>
                                                    <option value="8x5">Custom / Business Hours (Custom Days & Timings)</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Operating Timezone <span className="text-red-500 ml-0.5">*</span></label>
                                                <select
                                                    value={editTierTimezone}
                                                    onChange={(e) => {
                                                        const tz = e.target.value;
                                                        setEditTierTimezone(tz);
                                                        generateScheduleText(editTierBhMode, editWorkDays, editStartTime, editEndTime, tz);
                                                    }}
                                                    className="w-full h-8 px-2 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                >
                                                    <option value="IST (+5:30)">India Standard Time (IST / UTC+5:30)</option>
                                                    <option value="UTC (+0:00)">Universal Coordinated Time (UTC)</option>
                                                    <option value="EST (-5:00)">Eastern Standard Time (EST / UTC-5:00)</option>
                                                    <option value="PST (-8:00)">Pacific Standard Time (PST / UTC-8:00)</option>
                                                    <option value="CST (-6:00)">Central Standard Time (CST / UTC-6:00)</option>
                                                    <option value="GMT (+0:00)">Greenwich Mean Time (GMT / UTC+0:00)</option>
                                                </select>
                                            </div>
                                        </div>

                                        {editTierBhMode !== "24x7" && (
                                            <div className="space-y-2.5 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                                                <div>
                                                    <label className="block mb-1 font-bold text-slate-900 text-xs">
                                                        Select Operating Working Days <span className="text-red-500 ml-0.5">*</span>:
                                                    </label>
                                                    <div className="flex flex-wrap gap-1">
                                                        {ALL_DAYS.map((day) => {
                                                            const isSelected = editWorkDays.includes(day);
                                                            return (
                                                                <button
                                                                    key={day}
                                                                    type="button"
                                                                    onClick={() => toggleWorkDay(day)}
                                                                    className={`px-2 py-1 rounded-md text-xs font-bold transition cursor-pointer ${isSelected
                                                                        ? "bg-[#1B45A8] text-white shadow-xs"
                                                                        : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                                                                        }`}
                                                                >
                                                                    {day}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-slate-200/80">
                                                    <div>
                                                        <label className="block mb-0.5 font-bold text-slate-900 text-xs">Shift Start Time <span className="text-red-500 ml-0.5">*</span></label>
                                                        <input
                                                            type="time"
                                                            value={editStartTime}
                                                            onChange={(e) => {
                                                                const st = e.target.value;
                                                                setEditStartTime(st);
                                                                generateScheduleText(editTierBhMode, editWorkDays, st, editEndTime, editTierTimezone);
                                                            }}
                                                            className="w-full h-7 px-2 py-0.5 rounded border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block mb-0.5 font-bold text-slate-900 text-xs">Shift End Time <span className="text-red-500 ml-0.5">*</span></label>
                                                        <input
                                                            type="time"
                                                            value={editEndTime}
                                                            onChange={(e) => {
                                                                const et = e.target.value;
                                                                setEditEndTime(et);
                                                                generateScheduleText(editTierBhMode, editWorkDays, editStartTime, et, editTierTimezone);
                                                            }}
                                                            className="w-full h-7 px-2 py-0.5 rounded border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        <div>
                                            <label className="block mb-1 font-bold text-slate-900 text-xs">Business Hours Schedule Text <span className="text-red-500 ml-0.5">*</span></label>
                                            <input
                                                type="text"
                                                value={editTierBhText}
                                                onChange={(e) => setEditTierBhText(e.target.value)}
                                                placeholder="e.g. Mon-Fri Custom Business Hours (09:00 - 18:00 IST)"
                                                className="w-full h-8 px-2.5 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                            />
                                            <p className="text-[10.5px] text-slate-500 mt-0.5">Human readable schedule displayed on customer contracts and service level badges.</p>
                                        </div>
                                    </div>
                                )}

                                {/* TAB 3: REOPEN & AUTO-CLOSE GOVERNANCE */}
                                {modalSubTab === "reopen" && (
                                    <div className="space-y-3 bg-slate-50/70 p-3 rounded-lg border border-slate-200">
                                        <div>
                                            <label className="block mb-1 font-bold text-slate-900 text-xs">
                                                Max Reopen &amp; Auto-Close Window <span className="text-red-500 ml-0.5">*</span>
                                            </label>
                                            <div className="flex items-center rounded-md border border-slate-300 bg-white overflow-hidden focus-within:border-[#1B45A8] focus-within:ring-1 focus-within:ring-[#1B45A8]">
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max={editTierAutoCloseUnit === "days" ? 30 : editTierAutoCloseUnit === "hrs" ? 720 : 43200}
                                                    value={editTierAutoCloseDays}
                                                    onKeyDown={(e) => { if (e.key === "-" || e.key === "e" || e.key === "+") e.preventDefault(); }}
                                                    onWheel={(e) => (e.target as HTMLElement).blur()}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        if (val === "") {
                                                            setEditTierAutoCloseDays("");
                                                            setEditTierReopenWindow("");
                                                        } else {
                                                            const num = parseInt(val, 10);
                                                            const safeNum = isNaN(num) ? "" : Math.max(1, num);
                                                            setEditTierAutoCloseDays(safeNum);
                                                            const calc = toHoursAndDays(safeNum, editTierAutoCloseUnit);
                                                            setEditTierReopenWindow(calc.reopenWindowHours);
                                                        }
                                                    }}
                                                    placeholder="e.g. 2"
                                                    className="w-full h-8 px-2.5 py-1 text-xs font-bold bg-white focus:outline-none min-w-0"
                                                />
                                                <select
                                                    value={editTierAutoCloseUnit}
                                                    onChange={(e) => {
                                                        const nextUnit = e.target.value as "days" | "hrs" | "mins";
                                                        const nextVal = convertAutoCloseUnit(editTierAutoCloseDays, editTierAutoCloseUnit, nextUnit);
                                                        setEditTierAutoCloseUnit(nextUnit);
                                                        setEditTierAutoCloseDays(nextVal);
                                                        if (nextVal !== "") {
                                                            const calc = toHoursAndDays(nextVal, nextUnit);
                                                            setEditTierReopenWindow(calc.reopenWindowHours);
                                                        }
                                                    }}
                                                    className="h-8 px-2 text-xs font-bold bg-slate-50 border-l border-slate-200 text-slate-700 focus:outline-none cursor-pointer shrink-0"
                                                >
                                                    <option value="days">Days</option>
                                                    <option value="hrs">Hours</option>
                                                    <option value="mins">Minutes</option>
                                                </select>
                                            </div>
                                            <p className="text-[10.5px] text-slate-500 mt-0.5">
                                                {formatAutoCloseHelperText(editTierAutoCloseDays, editTierAutoCloseUnit)}
                                            </p>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2.5">
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Reopen SLA Timer Policy <span className="text-red-500 ml-0.5">*</span></label>
                                                <select
                                                    value={editTierReopenBehavior === "grace" ? "resume" : editTierReopenBehavior}
                                                    onChange={(e) => setEditTierReopenBehavior(e.target.value as "resume" | "reset")}
                                                    className="w-full h-8 px-2 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                >
                                                    <option value="resume">Resume Previous SLA Counter</option>
                                                    <option value="reset">Reset & Start Fresh SLA Clock</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block mb-1 font-bold text-slate-900 text-xs">Reopen Assignment Policy <span className="text-red-500 ml-0.5">*</span></label>
                                                <select
                                                    value={editTierReopenRoute}
                                                    onChange={(e) => setEditTierReopenRoute(e.target.value)}
                                                    className="w-full h-8 px-2 py-1 rounded-md border border-slate-300 text-xs font-bold bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
                                                >
                                                    <option value="previous_engineer">Reassign to Previous Engineer</option>
                                                    <option value="group_queue">Route to Group Queue</option>
                                                    <option value="manager_queue">Route to Manager Queue</option>
                                                </select>
                                            </div>
                                        </div>
                                        <p className="text-[10.5px] text-slate-500">Defines automated incident routing when a customer reopens a resolved incident.</p>

                                        <div className="p-2 bg-[#EEF6FD] rounded border border-[#CFE3F6] text-[10.5px] text-slate-700">
                                            <span className="font-bold text-[#1B45A8]">Auto-Close Rule: </span>
                                            {formatAutoCloseRuleText(editTierAutoCloseDays, editTierAutoCloseUnit)}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Compact Fixed Footer */}
                            <div className="shrink-0 px-4 py-2.5 flex justify-between items-center border-t border-slate-100 bg-slate-50/90 rounded-b-xl">
                                <div>
                                    {modalSubTab === "schedule" && (
                                        <button
                                            type="button"
                                            onClick={() => setModalSubTab("timers")}
                                            className="px-3 py-1.5 rounded-md bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 cursor-pointer"
                                        >
                                            &larr; Previous: SLA Timers
                                        </button>
                                    )}
                                    {modalSubTab === "reopen" && (
                                        <button
                                            type="button"
                                            onClick={() => setModalSubTab("schedule")}
                                            className="px-3 py-1.5 rounded-md bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 cursor-pointer"
                                        >
                                            &larr; Previous: Business Hours
                                        </button>
                                    )}
                                </div>

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setEditingTier(null)}
                                        className="px-3 py-1.5 rounded-md border border-slate-300 font-bold text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-4 py-1.5 rounded-md bg-[#1B45A8] text-white font-extrabold text-xs hover:bg-brand-700 cursor-pointer shadow-xs"
                                    >
                                        Save SLA Tier Changes
                                    </button>
                                    {modalSubTab === "timers" && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (validateEditTierTimers()) {
                                                    setModalSubTab("schedule");
                                                }
                                            }}
                                            className="px-3.5 py-1.5 rounded-md bg-blue-50 text-[#1B45A8] border border-blue-200 font-extrabold text-xs hover:bg-blue-100 cursor-pointer shadow-xs"
                                        >
                                            Next: Business Hours &rarr;
                                        </button>
                                    )}
                                    {modalSubTab === "schedule" && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (validateEditTierSchedule()) {
                                                    setModalSubTab("reopen");
                                                }
                                            }}
                                            className="px-3.5 py-1.5 rounded-md bg-blue-50 text-[#1B45A8] border border-blue-200 font-extrabold text-xs hover:bg-blue-100 cursor-pointer shadow-xs"
                                        >
                                            Next: Reopen Governance &rarr;
                                        </button>
                                    )}
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}
                </>
            ) : (
                <ProblemSLAManagementView />
            )}
        </div>
    );
}
