import React, { useState, useMemo, useEffect } from "react";
import { useParams } from "react-router-dom";
import { useAuthStore } from "../store/authStore";
import { useTenantStore } from "../store/tenantStore";
import { useCustomerContextStore } from "../store/customerContextStore";
import {
  useRoutingRules,
  useCreateRoutingRule,
  useUpdateRoutingRule,
  useDeleteRoutingRule,
  useReorderRoutingRules,
  type RoutingRule,
  type TargetGroupItem,
} from "../hooks/useRoutingRules";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useCategories } from "../hooks/useCategories";
import { useCustomers } from "../hooks/useCustomers";
import {
  GitFork, Plus, ArrowUp, ArrowDown,
  ToggleLeft, ToggleRight,
  Edit2, Trash2, X, Check, Building2, ChevronDown,
  Tags, Search, AlertTriangle, ShieldCheck
} from "lucide-react";
import { PaginationControl } from "./PaginationControl";

// ── Multi-Select Dropdown with Enterprise Compact Chips & '+N More' Popover ───
interface MultiSelectOption {
  value: string;
  label: string;
  badge?: string;
}

function MultiSelectDropdown({
  label,
  allLabel = "* (All)",
  options,
  selectedValues,
  onChange,
  disabled = false,
}: {
  label: string;
  allLabel?: string;
  options: MultiSelectOption[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [manageSearch, setManageSearch] = useState("");

  const isAllSelected = selectedValues.length === 0 || selectedValues.includes("*");

  const filteredOptions = options.filter(opt => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      opt.label.toLowerCase().includes(q) ||
      (opt.badge && opt.badge.toLowerCase().includes(q))
    );
  });

  const handleToggleOption = (val: string) => {
    if (val === "*") {
      onChange(["*"]);
      return;
    }

    let next: string[];
    if (isAllSelected) {
      next = [val];
    } else if (selectedValues.includes(val)) {
      next = selectedValues.filter(v => v !== val);
      if (next.length === 0) {
        next = ["*"];
      }
    } else {
      next = [...selectedValues.filter(v => v !== "*"), val];
    }
    onChange(next);
  };

  const handleRemoveChip = (val: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const next = selectedValues.filter(v => v !== val);
    onChange(next.length === 0 ? ["*"] : next);
  };

  const handleSelectAll = () => {
    if (search.trim()) {
      const filteredVals = filteredOptions.map(o => o.value);
      const combined = Array.from(new Set([...selectedValues.filter(v => v !== "*"), ...filteredVals]));
      onChange(combined);
    } else {
      onChange(options.map(o => o.value));
    }
  };

  const handleClearSelection = () => {
    onChange([]);
  };

  // Selected non-wildcard options mapped to objects
  const selectedOptions = useMemo(() => {
    if (isAllSelected) return [];
    return selectedValues
      .map(val => options.find(o => o.value === val) || { value: val, label: val })
      .filter(Boolean);
  }, [isAllSelected, selectedValues, options]);

  const maxVisibleChips = 4;
  const visibleChips = selectedOptions.slice(0, maxVisibleChips);
  const hiddenCount = selectedOptions.length - maxVisibleChips;

  const filteredManageOptions = selectedOptions.filter(opt => {
    const q = manageSearch.trim().toLowerCase();
    if (!q) return true;
    return opt.label.toLowerCase().includes(q);
  });

  return (
    <div className="relative">
      <div className="flex items-center justify-between mb-1">
        <label className="block text-[13px] font-bold text-slate-700 uppercase">{label}</label>
        {!isAllSelected && selectedOptions.length > 0 && (
          <span className="text-[11px] font-bold text-slate-500">
            {selectedOptions.length} Selected
          </span>
        )}
      </div>

      {/* Main trigger box */}
      <div
        onClick={() => !disabled && setIsOpen(!isOpen)}
        className={`w-full min-h-[42px] max-h-24 overflow-y-auto rounded-lg border border-slate-300 p-1.5 px-2.5 text-[13px] font-semibold text-slate-800 bg-white shadow-2xs hover:border-slate-400 transition cursor-pointer flex items-center justify-between gap-2 flex-wrap ${
          disabled ? "bg-slate-100 cursor-not-allowed" : ""
        }`}
      >
        {isAllSelected ? (
          <span className="text-slate-500 italic font-bold py-1 px-1">{allLabel}</span>
        ) : selectedOptions.length === 0 ? (
          <span className="text-slate-400 italic font-medium py-1 px-1">None selected</span>
        ) : (
          <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
            {visibleChips.map(opt => (
              <span
                key={opt.value}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-[#1B45A8] text-xs font-bold shadow-2xs shrink-0 max-w-[170px]"
                title={opt.label}
              >
                <span className="truncate">{opt.label}</span>
                <button
                  type="button"
                  onClick={e => handleRemoveChip(opt.value, e)}
                  className="hover:text-red-600 hover:bg-blue-100/60 rounded p-0.5 cursor-pointer transition"
                  title={`Remove ${opt.label}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}

            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setIsManageModalOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#1B45A8] text-xs font-bold shadow-2xs transition cursor-pointer shrink-0"
                title={`Click to view and manage all ${selectedOptions.length} selected items`}
              >
                <span>+{hiddenCount} more ▾</span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-1 ml-auto shrink-0">
          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
        </div>
      </div>

      {/* Main Options Dropdown Menu */}
      {isOpen && !disabled && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div className="absolute z-50 mt-1 w-full rounded-lg bg-white border border-slate-200 shadow-xl overflow-hidden text-xs">
            {/* Search Input & Action Toolbar */}
            <div className="p-2 border-b border-slate-100 bg-slate-50 space-y-1.5">
              <input
                type="text"
                placeholder={`Search ${label.toLowerCase()}...`}
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none bg-white font-medium"
                autoFocus
              />
              <div className="flex items-center justify-between text-[11px] px-1 font-bold">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-[#1B45A8] hover:underline cursor-pointer"
                >
                  Select All
                </button>
                {!isAllSelected && selectedOptions.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="text-rose-600 hover:underline cursor-pointer"
                  >
                    Clear Selection
                  </button>
                )}
              </div>
            </div>

            {/* Options List */}
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {/* All Option */}
              <button
                type="button"
                onClick={handleSelectAll}
                className={`w-full flex items-center justify-between px-3 py-2 text-left transition cursor-pointer ${
                  isAllSelected ? "bg-blue-50 text-[#1B45A8] font-bold" : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span>{allLabel}</span>
                {isAllSelected && <Check className="h-3.5 w-3.5 text-[#1B45A8] shrink-0" />}
              </button>

              {/* Specific Options */}
              {filteredOptions.map(opt => {
                const checked = !isAllSelected && selectedValues.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleToggleOption(opt.value)}
                    className={`w-full flex items-center justify-between px-3 py-2 text-left transition cursor-pointer ${
                      checked ? "bg-blue-50 text-[#1B45A8] font-bold" : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 flex-1 min-w-0 pr-2">
                      <span className="truncate" title={opt.label}>{opt.label}</span>
                      {opt.badge && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-lg bg-slate-100 text-slate-600 font-mono shrink-0">
                          {opt.badge}
                        </span>
                      )}
                    </div>
                    {checked && <Check className="h-3.5 w-3.5 text-[#1B45A8] shrink-0" />}
                  </button>
                );
              })}

              {filteredOptions.length === 0 && (
                <p className="px-3 py-3 text-center text-slate-400 italic">No options found</p>
              )}
            </div>
          </div>
        </>
      )}

      {/* Popover / Modal to view and manage all selected categories */}
      {isManageModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-md w-full p-5 shadow-2xl space-y-3.5 border border-slate-200 animate-fade-in">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h4 className="text-sm font-bold text-slate-900">
                Selected {label} ({selectedOptions.length})
              </h4>
              <button
                type="button"
                onClick={() => {
                  setIsManageModalOpen(false);
                  setManageSearch("");
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              type="text"
              placeholder={`Search selected ${label.toLowerCase()}...`}
              value={manageSearch}
              onChange={e => setManageSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none bg-slate-50 focus:bg-white font-medium"
            />

            <div className="max-h-60 overflow-y-auto flex flex-wrap gap-1.5 p-1 border border-slate-100 rounded-lg bg-slate-50/50">
              {filteredManageOptions.length === 0 ? (
                <p className="p-4 text-center text-xs text-slate-400 w-full italic">No matching items</p>
              ) : (
                filteredManageOptions.map(opt => (
                  <span
                    key={opt.value}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[#1B45A8] text-xs font-bold shadow-2xs"
                    title={opt.label}
                  >
                    <span className="truncate max-w-[200px]">{opt.label}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveChip(opt.value)}
                      className="hover:text-red-600 hover:bg-slate-100 rounded p-0.5 cursor-pointer"
                      title={`Remove ${opt.label}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))
              )}
            </div>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  handleClearSelection();
                  setIsManageModalOpen(false);
                }}
                className="text-rose-600 font-bold hover:underline cursor-pointer"
              >
                Remove All
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsManageModalOpen(false);
                  setManageSearch("");
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#1B45A8] text-white font-bold hover:bg-blue-800 transition cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Multi-Group Picker ─────────────────────────────────────────────────────────
function GroupPicker({
  groups,
  selected,
  onToggle
}: {
  groups: { id: string; name: string; support_level?: string; owner_type?: string; customer_name?: string }[];
  selected: TargetGroupItem[];
  onToggle: (g: TargetGroupItem) => void;
}) {
  const [search, setSearch] = useState("");
  const filtered = groups.filter(g =>
    g.name.toLowerCase().includes(search.toLowerCase()) ||
    (g.customer_name && g.customer_name.toLowerCase().includes(search.toLowerCase()))
  );
  const selectedIds = new Set(selected.map(s => s.id));

  return (
    <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
      <div className="px-3 pt-2 pb-1 border-b border-slate-100">
        <input
          type="text"
          placeholder="Search assignment groups..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full text-xs text-slate-700 border-0 outline-none bg-transparent font-medium"
        />
      </div>
      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
        {filtered.map(g => {
          const active = selectedIds.has(g.id);
          const isCustomer = g.owner_type === "CUSTOMER";
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => onToggle({ id: g.id, name: g.name })}
              className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs transition cursor-pointer ${
                active ? "bg-brand-50 text-brand-800 font-bold" : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold">{g.name}</span>
                {g.support_level && (
                  <span className="text-[10px] text-slate-400 font-normal">({g.support_level})</span>
                )}
                {isCustomer ? (
                  <span className="inline-flex items-center gap-0.5 text-[9px] bg-[#EEF6FD] text-[#0B3D91] border border-[#CFE3F6] px-1.5 py-0.5 rounded-lg font-bold">
                    <Building2 className="h-2.5 w-2.5" />
                    {g.customer_name || "Customer Group"}
                  </span>
                ) : (
                  <span className="inline-flex items-center text-[9px] bg-sky-50 text-sky-700 border border-sky-200 px-1.5 py-0.5 rounded-lg font-bold">
                    MSP Group
                  </span>
                )}
              </div>
              {active && <Check className="h-3.5 w-3.5 text-brand-600 shrink-0" />}
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p className="px-3 py-4 text-center text-xs text-slate-400">No groups found</p>
        )}
      </div>
    </div>
  );
}

// ── Selected Group Tags ────────────────────────────────────────────────────────
function SelectedGroupTags({
  selected,
  onRemove
}: {
  selected: TargetGroupItem[];
  onRemove: (id: string) => void;
}) {
  if (selected.length === 0) {
    return (
      <p className="text-[11px] text-slate-400 italic">No groups selected. Pick at least one below.</p>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {selected.map((g, i) => (
        <span
          key={g.id}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
            i === 0
              ? "bg-brand-600 text-white border-brand-600"
              : "bg-brand-50 text-brand-700 border-brand-200"
          }`}
        >
          {i === 0 && <span className="text-[10px] opacity-75 mr-0.5">PRIMARY</span>}
          {g.name}
          <button
            type="button"
            onClick={() => onRemove(g.id)}
            className="ml-0.5 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────────
export function RoutingRulesTab({
  customerId: initialCustomerId,
  moduleType: initialModuleType = "incident",
}: {
  customerId?: string;
  moduleType?: "incident" | "problem";
} = {}) {
  const { user } = useAuthStore();
  const isCustomerUser = Boolean(user?.customer_id);

  const [activeModuleType, setActiveModuleType] = useState<"incident" | "problem">(initialModuleType);

  useEffect(() => {
    if (initialModuleType) {
      setActiveModuleType(initialModuleType);
    }
  }, [initialModuleType]);

  const routeParams = useParams<{ customerSlug?: string; mspSlug?: string }>();
  const { customerSlug: storeCustomerSlug } = useTenantStore();
  const { selectedCustomerId } = useCustomerContextStore();

  const currentSlug = routeParams.customerSlug || storeCustomerSlug;

  const { data: customers } = useCustomers();

  // Active customer context resolution (prop -> customer user -> URL slug -> dropdown context)
  const activeCustomer = useMemo(() => {
    if (initialCustomerId && customers) {
      return customers.find(c => c.id === initialCustomerId) || null;
    }
    if (user?.customer_id && customers) {
      return customers.find(c => c.id === user.customer_id) || null;
    }
    if (currentSlug && customers) {
      const match = customers.find(
        c => (c.slug && c.slug.toLowerCase() === currentSlug.toLowerCase()) ||
             (c.code && c.code.toLowerCase() === currentSlug.toLowerCase()) ||
             (c.name && c.name.toLowerCase() === currentSlug.toLowerCase())
      );
      if (match) return match;
    }
    if (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal" && customers) {
      return customers.find(c => c.id === selectedCustomerId) || null;
    }
    return null;
  }, [initialCustomerId, user?.customer_id, currentSlug, selectedCustomerId, customers]);

  const activeCustomerId = initialCustomerId || (
    isCustomerUser ? user?.customer_id : (activeCustomer?.id || undefined)
  );

  const { data: rules, isLoading } = useRoutingRules(
    {
      customer_id: activeCustomerId,
      module_type: activeModuleType,
    }
  );

  const { data: incidentRules } = useRoutingRules({
    customer_id: activeCustomerId,
    module_type: "incident",
  });

  const { data: problemRules } = useRoutingRules({
    customer_id: activeCustomerId,
    module_type: "problem",
  });

  const { data: assignmentGroups } = useAssignmentGroups();
  const { data: categories } = useCategories();

  // Filter available assignment groups based on activeModuleType
  const availableGroups = useMemo(() => {
    if (!assignmentGroups) return [];
    return assignmentGroups.filter((g: any) => {
      const gMod = (g.module_type || "incident").toLowerCase();
      if (activeModuleType === "problem") {
        return gMod === "problem" || gMod === "both";
      }
      return gMod === "incident" || gMod === "both";
    });
  }, [assignmentGroups, activeModuleType]);

  const createRule = useCreateRoutingRule();
  const updateRule = useUpdateRoutingRule();
  const deleteRule = useDeleteRoutingRule();
  const reorderRules = useReorderRoutingRules();

  // Pagination state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const paginatedRules = useMemo(() => {
    if (!rules) return [];
    const start = (page - 1) * pageSize;
    return rules.slice(start, start + pageSize);
  }, [rules, page, pageSize]);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RoutingRule | null>(null);

  // Table category viewer modal state
  const [viewCategoriesRule, setViewCategoriesRule] = useState<{ ruleName: string; categories: string[] } | null>(null);
  const [catSearch, setCatSearch] = useState("");

  // Form state (Multi-Select Arrays)
  const [ruleName, setRuleName] = useState("");
  const [incidentSource, setIncidentSource] = useState<string>("*");
  const [selectedProblemTypes, setSelectedProblemTypes] = useState<string[]>(["*"]);
  const [selectedCustomers, setSelectedCustomers] = useState<string[]>(["*"]);
  const [selectedPriorities, setSelectedPriorities] = useState<string[]>(["*"]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(["*"]);
  const [selectedGroups, setSelectedGroups] = useState<TargetGroupItem[]>([]);
  const [enableAutoAssign, setEnableAutoAssign] = useState(true);
  const [assignmentStrategy, setAssignmentStrategy] = useState("group_queue");
  const [ruleModalError, setRuleModalError] = useState<string | null>(null);

  // Dynamic Options for MultiSelect
  const customerOptions = useMemo<MultiSelectOption[]>(() => {
    const mspLabel = user?.msp_name ? `${user.msp_name} (Internal / Self Desk)` : "MSP Internal / Self Desk";
    const opts: MultiSelectOption[] = [
      { value: "msp_internal", label: mspLabel, badge: "MSP" }
    ];
    if (customers) {
      customers.forEach(c => {
        opts.push({ value: c.id, label: c.name, badge: c.code });
      });
    }
    return opts;
  }, [customers]);

  const priorityOptions = useMemo<MultiSelectOption[]>(() => [
    { value: "P1 - Critical", label: "P1 - Critical" },
    { value: "P2 - High", label: "P2 - High" },
    { value: "P3 - Moderate", label: "P3 - Moderate" },
    { value: "P4 - Low", label: "P4 - Low" },
  ], []);

  const problemTypeOptions = useMemo<MultiSelectOption[]>(() => [
    { value: "Reactive", label: "Reactive Problem" },
    { value: "Proactive", label: "Proactive Problem" },
  ], []);

  const categoryOptions = useMemo<MultiSelectOption[]>(() => {
    if (!categories) return [];
    return categories.map(c => ({
      value: c.name,
      label: c.name,
      badge: c.code,
    }));
  }, [categories]);

  const resetForm = () => {
    setRuleName(""); 
    setIncidentSource("*");
    setSelectedProblemTypes(["*"]);
    setSelectedCustomers(activeCustomer ? [activeCustomer.id] : ["*"]);
    setSelectedPriorities(["*"]);
    setSelectedCategories(["*"]);
    setSelectedGroups([]); setEnableAutoAssign(true);
    setAssignmentStrategy("group_queue"); setEditingRule(null);
  };

  const handleOpenCreate = () => { resetForm(); setIsModalOpen(true); };

  const handleOpenEdit = (rule: RoutingRule) => {
    setEditingRule(rule);
    setRuleName(rule.rule_name);
    setIncidentSource(rule.incident_source || "*");

    // Hydrate Problem Types
    const pTypeVal = (rule as any).problem_type || "*";
    if (pTypeVal !== "*") {
      const parts = pTypeVal.split(",").map((s: string) => s.trim()).filter(Boolean);
      setSelectedProblemTypes(parts.length > 0 ? parts : ["*"]);
    } else {
      setSelectedProblemTypes(["*"]);
    }
    
    // Hydrate Customers
    const ruleCustName = (rule as any).customer_name || "*";
    if (ruleCustName.toLowerCase().includes("msp") || ruleCustName.toLowerCase().includes("internal")) {
      setSelectedCustomers(["msp_internal"]);
    } else if (ruleCustName && ruleCustName !== "*") {
      const parts = ruleCustName.split(",").map((s: string) => s.trim()).filter(Boolean);
      const custValList = parts.map(p => {
        const matchingCust = customers?.find(c => c.name.toLowerCase() === p.toLowerCase() || c.id === p);
        return matchingCust ? matchingCust.id : p;
      });
      setSelectedCustomers(custValList.length > 0 ? custValList : ["*"]);
    } else {
      setSelectedCustomers(["*"]);
    }

    // Hydrate Categories
    const catName = rule.category_name || "*";
    if (catName !== "*") {
      const parts = catName.split(",").map((s: string) => s.trim()).filter(Boolean);
      setSelectedCategories(parts.length > 0 ? parts : ["*"]);
    } else {
      setSelectedCategories(["*"]);
    }

    // Hydrate Priorities
    const prioVal = rule.priority || "*";
    if (prioVal !== "*") {
      const parts = prioVal.split(",").map((s: string) => s.trim()).filter(Boolean);
      setSelectedPriorities(parts.length > 0 ? parts : ["*"]);
    } else {
      setSelectedPriorities(["*"]);
    }

    // Hydrate selected groups from rule
    setSelectedGroups(
      rule.target_groups?.length
        ? rule.target_groups
        : [{ id: rule.target_assignment_group_id, name: rule.target_assignment_group_name }]
    );
    setEnableAutoAssign(rule.is_active !== false && rule.enable_auto_assignment !== false);
    setAssignmentStrategy(rule.assignment_strategy || "group_queue");
    setIsModalOpen(true);
  };

  const handleToggleGroup = (g: TargetGroupItem) => {
    setSelectedGroups(prev => {
      const exists = prev.find(s => s.id === g.id);
      return exists ? prev.filter(s => s.id !== g.id) : [...prev, g];
    });
  };

  const handleRemoveGroup = (id: string) => {
    setSelectedGroups(prev => prev.filter(s => s.id !== id));
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    setRuleModalError(null);
    if (!ruleName.trim()) {
      setRuleModalError("Rule Name is mandatory. Please enter a rule name.");
      return;
    }
    if (selectedGroups.length === 0) {
      setRuleModalError("Please select at least one Target Assignment Group for routing.");
      return;
    }

    const primary = selectedGroups[0];

    let finalCustName = "*";
    let finalCustId = null;

    if (isCustomerUser) {
      finalCustId = user?.customer_id || null;
      finalCustName = user?.customer_name || "*";
    } else if (!selectedCustomers.includes("*") && selectedCustomers.length > 0) {
      const names = selectedCustomers.map(val => {
        if (val === "msp_internal") return user?.msp_name ? `${user.msp_name} (Internal)` : "MSP Internal";
        const found = customers?.find(c => c.id === val);
        return found ? found.name : val;
      });
      finalCustName = names.join(", ");
      const nonMspIds = selectedCustomers.filter(v => v !== "msp_internal");
      if (nonMspIds.length === 1) {
        finalCustId = nonMspIds[0];
      }
    }

    const finalCategoryName = selectedCategories.includes("*") || selectedCategories.length === 0 ? "*" : selectedCategories.join(", ");
    const finalSubcategoryName = "*";
    const finalPriority = selectedPriorities.includes("*") || selectedPriorities.length === 0 ? "*" : selectedPriorities.join(", ");
    const finalProblemType = activeModuleType === "problem"
      ? (selectedProblemTypes.includes("*") || selectedProblemTypes.length === 0 ? "*" : selectedProblemTypes.join(", "))
      : "*";

    const payload = {
      rule_name: ruleName,
      module_type: activeModuleType,
      problem_type: finalProblemType,
      incident_source: activeModuleType === "problem" ? "*" : incidentSource,
      customer_id: finalCustId,
      customer_name: finalCustName,
      category_name: finalCategoryName,
      subcategory_name: finalSubcategoryName,
      priority: finalPriority,
      target_assignment_group_id: primary.id,
      target_assignment_group_name: primary.name,
      target_groups: selectedGroups,
      is_active: enableAutoAssign,
      enable_auto_assignment: enableAutoAssign,
      assignment_strategy: assignmentStrategy
    };

    if (editingRule) {
      updateRule.mutate({ id: editingRule.id, payload }, { onSuccess: () => setIsModalOpen(false) });
    } else {
      createRule.mutate(payload, { onSuccess: () => setIsModalOpen(false) });
    }
  };

  const handleMoveRule = (index: number, direction: "up" | "down") => {
    if (!rules) return;
    const newRules = [...rules];
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newRules.length) return;
    [newRules[index], newRules[targetIndex]] = [newRules[targetIndex], newRules[index]];
    reorderRules.mutate(newRules.map(r => r.id));
  };

  const handleToggleActive = (rule: RoutingRule) => {
    const nextActive = !rule.is_active;
    updateRule.mutate({ 
      id: rule.id, 
      payload: { 
        is_active: nextActive,
        enable_auto_assignment: nextActive
      } 
    });
  };

  return (
    <div className="space-y-6">
      {/* Module Type Selector Sub-Tabs (Incident vs Problem Routing Rules) */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => { setActiveModuleType("incident"); setPage(1); }}
          className={`px-4 py-2 rounded-lg text-[13px] font-bold transition flex items-center gap-2 cursor-pointer ${
            activeModuleType === "incident"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"
          }`}
        >
          <GitFork className="h-4 w-4" /> Incident Routing Rules ({incidentRules?.length || 0})
        </button>
        <button
          type="button"
          onClick={() => { setActiveModuleType("problem"); setPage(1); }}
          className={`px-4 py-2 rounded-lg text-[13px] font-bold transition flex items-center gap-2 cursor-pointer ${
            activeModuleType === "problem"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"
          }`}
        >
          <AlertTriangle className={`h-4 w-4 ${activeModuleType === "problem" ? "text-amber-300" : "text-amber-500"}`} /> Problem Routing Rules ({problemRules?.length || 0})
        </button>
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-lg border border-slate-200 shadow-2xs">
        <div>
          <h2 className="text-[15px] font-extrabold text-slate-900 flex items-center gap-2 tracking-tight">
            {activeModuleType === "problem" ? (
              <>
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                Problem Assignment Routing Rules
              </>
            ) : (
              <>
                <GitFork className="h-5 w-5 text-[#1B45A8]" />
                Enterprise Incident Routing Rules
              </>
            )}
          </h2>
          <p className="text-[13px] text-slate-500 font-medium mt-1">
            {activeModuleType === "problem"
              ? "Rules evaluated sequentially by Priority Order to automatically route Problems to authorized Problem Assignment Groups."
              : "Rules evaluated sequentially by Priority Order. Each rule can target one or multiple assignment groups."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-3.5 py-2 text-[13px] font-bold text-white shadow-2xs transition cursor-pointer">
            <Plus className="h-4 w-4" />
            {activeModuleType === "problem" ? "Create Problem Routing Rule" : "Create Routing Rule"}
          </button>
        </div>
      </div>

      {/* Rules Table */}
      <div className="bg-white rounded-lg shadow-2xs border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
          <div>
            <h3 className="font-extrabold text-slate-900 text-[15px]">
              Configured {activeModuleType === "problem" ? "Problem " : "Incident "}Routing Rules ({rules?.length || 0})
            </h3>
            <p className="text-[13px] text-slate-500 mt-0.5">Rules evaluated sequentially from Priority #1 downwards. Each rule can target multiple groups.</p>
          </div>
        </div>
        {isLoading ? (
          <div className="p-12 text-center text-slate-400 text-[13px] font-bold">Loading routing rules...</div>
        ) : !rules || rules.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            {activeModuleType === "problem" ? (
              <AlertTriangle className="h-8 w-8 text-slate-400 mx-auto" />
            ) : (
              <GitFork className="h-8 w-8 text-slate-400 mx-auto" />
            )}
            <h4 className="font-bold text-slate-800 text-[15px]">No {activeModuleType === "problem" ? "Problem " : "Incident "}Routing Rules Defined</h4>
            <p className="text-[13px] text-slate-500 max-w-sm mx-auto">
              Click "{activeModuleType === "problem" ? "Create Problem Routing Rule" : "Create Routing Rule"}" to configure automated routing.
            </p>
          </div>
        ) : (
          <div className="flex flex-col">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200">
                <thead className="bg-slate-50 text-[13px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-center w-16">Priority</th>
                    <th className="px-6 py-3 text-left">Rule Name</th>
                    <th className="px-6 py-3 text-left">Category</th>
                    <th className="px-6 py-3 text-left">Condition Badges</th>
                    <th className="px-6 py-3 text-left">Target Groups</th>
                    <th className="px-6 py-3 text-center">Status</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {paginatedRules.map((rule, idx) => {
                    const absoluteIndex = (page - 1) * pageSize + idx;
                    const groups = rule.target_groups?.length
                      ? rule.target_groups
                      : [{ id: rule.target_assignment_group_id, name: rule.target_assignment_group_name }];

                    const targetGroupObj = assignmentGroups?.find(ag => ag.id === rule.target_assignment_group_id || ag.name === rule.target_assignment_group_name);
                    const effectiveCustName = ((rule as any).customer_name && (rule as any).customer_name !== "*")
                      ? (rule as any).customer_name
                      : null;

                    return (
                      <tr key={rule.id} className={`hover:bg-slate-50/80 transition ${!rule.is_active ? "opacity-55 bg-slate-50/40" : ""}`}>
                        <td className="px-4 py-3.5 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center">
                            <span className="font-black text-[13px] font-mono bg-slate-100 text-slate-800 h-6 w-6 rounded-full flex items-center justify-center border border-slate-300">
                              {rule.priority_order}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-3.5 font-bold text-slate-900 max-w-[240px]">
                          <div className="min-w-0">
                            <span className="text-[15px] font-bold text-slate-900 block truncate" title={rule.rule_name}>{rule.rule_name}</span>
                            <span className="block text-[13px] text-slate-500 font-mono mt-0.5 truncate">strategy: {rule.assignment_strategy}</span>
                          </div>
                        </td>
                        <td className="px-6 py-3.5 text-[13px] font-bold text-slate-700 max-w-[280px]">
                          {(() => {
                            if (!rule.category_name || rule.category_name === "*") {
                              return <span className="bg-slate-100 text-slate-600 px-2.5 py-1 rounded-lg text-xs font-bold border border-slate-200">All Categories (*)</span>;
                            }
                            const cats = rule.category_name.split(",").map((s: string) => s.trim()).filter(Boolean);
                            if (cats.length <= 2) {
                              return (
                                <div className="flex flex-wrap gap-1 items-center">
                                  {cats.map((c: string, idx: number) => (
                                    <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold bg-slate-100 border border-slate-200 text-slate-800 truncate max-w-[125px]" title={c}>
                                      {c}
                                    </span>
                                  ))}
                                </div>
                              );
                            }
                            const visible = cats.slice(0, 2);
                            const moreCount = cats.length - 2;
                            return (
                              <div className="flex flex-wrap gap-1 items-center">
                                {visible.map((c: string, idx: number) => (
                                  <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold bg-slate-100 border border-slate-200 text-slate-800 truncate max-w-[110px]" title={c}>
                                    {c}
                                  </span>
                                ))}
                                <button 
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCatSearch("");
                                    setViewCategoriesRule({ ruleName: rule.rule_name, categories: cats });
                                  }}
                                  className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-bold bg-blue-50 border border-blue-200 text-[#1B45A8] cursor-pointer hover:bg-blue-100 hover:border-blue-300 transition shadow-2xs" 
                                  title="Click to view all categories"
                                >
                                  +{moreCount} more ▾
                                </button>
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-6 py-3.5 text-[13px]">
                          <div className="flex flex-wrap gap-1">
                            {effectiveCustName ? (
                              <span className="bg-cyan-50 text-cyan-800 px-2.5 py-1 rounded-lg text-[13px] font-bold border border-cyan-200 inline-flex items-center gap-1">
                                <Building2 className="h-3.5 w-3.5" /> {effectiveCustName}
                              </span>
                            ) : (rule as any).customer_name?.toLowerCase().includes("msp") || (rule as any).customer_name?.toLowerCase().includes("internal") ? (
                              <span className="bg-sky-50 text-sky-800 px-2.5 py-1 rounded-lg text-[13px] font-bold border border-sky-200 inline-flex items-center gap-1">
                                <Building2 className="h-3.5 w-3.5" /> {user?.msp_name ? `${user.msp_name} (Internal)` : "MSP (Internal)"}
                              </span>
                            ) : null}
                            {activeModuleType === "problem" ? (
                              rule.problem_type && rule.problem_type !== "*" ? (
                                <span className="bg-[#EEF6FD] text-[#0B3D91] px-2.5 py-1 rounded-lg text-[13px] font-bold border border-[#CFE3F6] inline-flex items-center gap-1">
                                  Type: {rule.problem_type}
                                </span>
                              ) : null
                            ) : (
                              rule.incident_source && rule.incident_source !== "*" && (
                                <span className="px-2.5 py-1 rounded-lg text-[13px] font-bold border inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border-emerald-200">
                                  Source: {rule.incident_source}
                                </span>
                              )
                            )}
                            {rule.priority !== "*" && <span className="bg-[#EEF6FD] text-[#153784] px-2.5 py-1 rounded-lg text-[13px] font-bold border border-[#CFE3F6]">{rule.priority}</span>}
                            {rule.impact !== "*" && <span className="bg-[#EEF6FD] text-[#2356C7] px-2.5 py-1 rounded-lg text-[13px] font-bold border border-[#CFE3F6]">Imp: {rule.impact}</span>}
                            {rule.department !== "*" && <span className="bg-[#EEF6FD] text-[#1B45A8] px-2.5 py-1 rounded-lg text-[13px] font-bold border border-[#CFE3F6]">Dept: {rule.department}</span>}
                            {rule.site_name !== "*" && <span className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg text-[13px] font-bold border border-slate-300">Loc: {rule.site_name}</span>}
                            {((activeModuleType === "problem" && (!rule.problem_type || rule.problem_type === "*")) || (activeModuleType !== "problem" && (!rule.incident_source || rule.incident_source === "*"))) && rule.category_name === "*" && rule.priority === "*" && rule.department === "*" && !effectiveCustName && (!rule.customer_name || rule.customer_name === "*") && (
                              <span className="bg-slate-100 text-slate-600 px-2.5 py-1 rounded-lg text-[13px] font-bold border border-slate-200">Wildcard (*)</span>
                            )}
                          </div>
                        </td>
                        {/* Multi-Group Cell */}
                        <td className="px-6 py-3.5 text-[13px]">
                          <div className="flex flex-wrap gap-1">
                            {groups.map((g, i) => (
                              <span key={g.id} className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[13px] font-bold ${i === 0 ? "bg-[#1B45A8] text-white" : "bg-brand-50 text-brand-700 border border-brand-200"}`}>
                                {g.name}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-6 py-3.5 text-center whitespace-nowrap">
                          <button onClick={() => handleToggleActive(rule)} className="cursor-pointer">
                            {rule.is_active ? (
                              <span className="inline-flex items-center gap-1 text-[13px] font-bold bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-lg border border-emerald-200">
                                <ToggleRight className="h-4 w-4 text-emerald-600" /> Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[13px] font-bold bg-slate-100 text-slate-500 px-2.5 py-1 rounded-lg border border-slate-200">
                                <ToggleLeft className="h-4 w-4 text-slate-400" /> Disabled
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="px-6 py-3.5 text-right whitespace-nowrap space-x-2">
                          <button onClick={() => handleOpenEdit(rule)} className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition cursor-pointer" title="Edit">
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button onClick={() => { if (confirm(`Delete rule '${rule.rule_name}'?`)) deleteRule.mutate(rule.id); }}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer" title="Delete">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            
            <PaginationControl
              currentPage={page}
              totalPages={Math.ceil((rules?.length || 0) / pageSize)}
              totalCount={rules?.length || 0}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(newSize) => {
                setPageSize(newSize);
                setPage(1);
              }}
              itemLabel="rules"
            />
          </div>
        )}
      </div>

      {/* Create / Edit Rule Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-2xl w-full p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h3 className="text-[15px] font-black text-slate-900 flex items-center gap-2">
                {activeModuleType === "problem" ? (
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                ) : (
                  <GitFork className="h-5 w-5 text-[#1B45A8]" />
                )}
                {editingRule
                  ? `Edit ${activeModuleType === "problem" ? "Problem" : "Incident"} Routing Rule`
                  : `Create ${activeModuleType === "problem" ? "Problem" : "Incident"} Routing Rule`}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="space-y-4 text-[13px]">
              {ruleModalError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[12.5px] font-medium flex items-start gap-2.5 shadow-2xs">
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="flex-1 leading-snug">{ruleModalError}</div>
                </div>
              )}
              {/* Rule name */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[13px] font-bold text-slate-700 uppercase">
                    Rule Name <span className="text-red-500">*</span>
                  </label>
                  <span className={`text-[11px] font-mono font-bold ${ruleName.length >= 100 ? "text-rose-600 font-extrabold" : "text-slate-400"}`}>
                    {ruleName.length}/100
                  </span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={100}
                  placeholder={activeModuleType === "problem" ? "e.g. Critical Database Failures → Database Problem Team" : "e.g. Critical Network Issues → L2 Network Team"}
                  value={ruleName}
                  onChange={e => setRuleName(e.target.value.slice(0, 100))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-[13px] font-bold text-slate-900 shadow-2xs focus:border-brand-500 outline-none"
                />
              </div>

              {/* Module Specific Condition: Problem Type vs Incident Source */}
              {activeModuleType === "problem" ? (
                <div>
                  <MultiSelectDropdown
                    label="Problem Type"
                    allLabel="* (All Problem Types)"
                    options={problemTypeOptions}
                    selectedValues={selectedProblemTypes}
                    onChange={setSelectedProblemTypes}
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[13px] font-bold text-slate-700 uppercase mb-1">Incident Source</label>
                  <div className="relative">
                    <select
                      value={incidentSource}
                      onChange={e => setIncidentSource(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2 font-bold text-slate-900 shadow-2xs focus:border-brand-500 outline-none bg-white appearance-none cursor-pointer text-[13px]"
                    >
                      <option value="*">* (All Sources)</option>
                      <option value="ITSM">ITSM Incident</option>
                      <option value="Integration">External Integration Webhook</option>
                    </select>
                    <ChevronDown className="h-4 w-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                  </div>
                </div>
              )}

              {/* Customer Account & Priority */}
              <div className="grid grid-cols-2 gap-3">
                {!isCustomerUser && (
                  <MultiSelectDropdown
                    label="Customer Account"
                    allLabel="* (All Customers)"
                    options={customerOptions}
                    selectedValues={selectedCustomers}
                    onChange={setSelectedCustomers}
                  />
                )}

                <div className={!isCustomerUser ? "" : "col-span-2"}>
                  <MultiSelectDropdown
                    label="Priority"
                    allLabel="* (All Priorities)"
                    options={priorityOptions}
                    selectedValues={selectedPriorities}
                    onChange={setSelectedPriorities}
                  />
                </div>
              </div>

              {/* Category */}
              <div>
                <MultiSelectDropdown
                  label="Category"
                  allLabel="* (All Categories)"
                  options={categoryOptions}
                  selectedValues={selectedCategories}
                  onChange={setSelectedCategories}
                />
              </div>

              {/* ── Multi-Group Target Picker ─────────────────────────────── */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div>
                  <label className="block text-[13px] font-bold text-brand-700 uppercase mb-1.5">
                    Target {activeModuleType === "problem" ? "Problem " : ""}Assignment Groups
                    <span className="ml-2 text-[11px] font-medium text-slate-400 normal-case">(First group is PRIMARY. Click to add/remove.)</span>
                  </label>

                  {/* Selected tags */}
                  <div className="mb-2 min-h-8">
                    <SelectedGroupTags selected={selectedGroups} onRemove={handleRemoveGroup} />
                  </div>

                  {/* Picker list */}
                  <GroupPicker
                    groups={availableGroups}
                    selected={selectedGroups}
                    onToggle={handleToggleGroup}
                  />

                  {selectedGroups.length === 0 && (
                    <p className="text-[11px] text-red-500 font-bold mt-1">Please select at least one assignment group.</p>
                  )}
                </div>

                <div className="flex items-center gap-4 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <label className="flex items-center gap-2 cursor-pointer text-[13px] font-bold text-slate-800">
                    <input type="checkbox" checked={enableAutoAssign} onChange={e => setEnableAutoAssign(e.target.checked)}
                      className="rounded text-[#1B45A8] focus:ring-[#1B45A8] h-4 w-4" />
                    Enable Auto Assignment
                  </label>
                  <span className="text-[13px] text-slate-500">Auto-routes matched tickets to the selected group(s).</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
                <button type="button" onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer text-[13px]">
                  Cancel
                </button>
                <button type="submit" disabled={createRule.isPending || updateRule.isPending}
                  className="px-5 py-2 rounded-lg bg-[#1B45A8] hover:bg-[#153784] font-bold text-white shadow-2xs cursor-pointer disabled:opacity-50 text-[13px] transition">
                  {editingRule ? "Update Rule" : activeModuleType === "problem" ? "Create Problem Rule" : "Create Rule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View All Categories Modal for Table */}
      {viewCategoriesRule && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-lg w-full p-5 shadow-2xl space-y-4 border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Tags className="h-4 w-4 text-[#1B45A8]" />
                  All Categories ({viewCategoriesRule.categories.length})
                </h4>
                <p className="text-xs text-slate-500 font-medium truncate max-w-sm mt-0.5" title={viewCategoriesRule.ruleName}>
                  Rule: {viewCategoriesRule.ruleName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setViewCategoriesRule(null);
                  setCatSearch("");
                }}
                className="text-slate-400 hover:text-slate-600 rounded-lg p-1 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search categories..."
                value={catSearch}
                onChange={e => setCatSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-500 outline-none font-medium"
                autoFocus
              />
            </div>

            <div className="max-h-72 overflow-y-auto p-2.5 border border-slate-100 rounded-lg bg-slate-50/50 flex flex-wrap gap-1.5">
              {viewCategoriesRule.categories
                .filter(c => !catSearch.trim() || c.toLowerCase().includes(catSearch.trim().toLowerCase()))
                .map((cat, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-800 shadow-2xs break-all"
                    title={cat}
                  >
                    {cat}
                  </span>
                ))}
              {viewCategoriesRule.categories.filter(c => !catSearch.trim() || c.toLowerCase().includes(catSearch.trim().toLowerCase())).length === 0 && (
                <p className="text-xs text-slate-400 italic py-6 text-center w-full">No matching categories found</p>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-bold text-slate-500">
                {viewCategoriesRule.categories.filter(c => !catSearch.trim() || c.toLowerCase().includes(catSearch.trim().toLowerCase())).length} of {viewCategoriesRule.categories.length} shown
              </span>
              <button
                type="button"
                onClick={() => {
                  setViewCategoriesRule(null);
                  setCatSearch("");
                }}
                className="px-4 py-2 rounded-lg bg-[#1B45A8] text-white text-xs font-bold hover:bg-blue-800 transition cursor-pointer shadow-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
