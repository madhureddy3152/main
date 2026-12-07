import { useState, useEffect, useMemo } from "react";
import { 
  FolderTree, Sliders, Clock, RefreshCw, ShieldAlert, Plus, Trash2, Edit2, Check, X, Settings2, Save, Layers, Calendar, Globe, GitFork, Activity, AlertCircle
} from "lucide-react";
import { 
  useCategories, usePaginatedCategories, useCreateCategory, useUpdateCategory, useDeleteCategory,
  type Category
} from "../hooks/useCategories";
import { useAdminConfig, useUpdateAdminConfig } from "../hooks/useAdminConfig";
import { RoutingRulesTab } from "../components/RoutingRulesTab";
import { IncidentFormConfigTab } from "../components/IncidentFormConfigTab";
import { PaginationControl } from "../components/PaginationControl";

export function AdminConsole() {
  const [activeTab, setActiveTab] = useState<"categories" | "incident_form">("categories");

  // Category Pagination State
  const [catPage, setCatPage] = useState(1);
  const [catPageSize, setCatPageSize] = useState(10);

  const { data: categories = [] } = useCategories(true);
  const { data: paginatedData, isLoading: isCatLoading } = usePaginatedCategories({
    page: catPage,
    pageSize: catPageSize,
    includeInactive: true,
  });
  const createCategory = useCreateCategory();
  const updateCategory = useUpdateCategory();
  const deleteCategory = useDeleteCategory();

  const { data: adminConfig } = useAdminConfig();
  const updateAdminConfig = useUpdateAdminConfig();

  // Category Modal Form State
  const [newCatName, setNewCatName] = useState("");
  const [catError, setCatError] = useState("");
  const [isAddCatOpen, setIsAddCatOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);

  const totalCategories = paginatedData?.total || 0;
  const totalCatPages = paginatedData?.total_pages || 1;

  useEffect(() => {
    if (catPage > totalCatPages && totalCatPages > 0) {
      setCatPage(totalCatPages);
    }
  }, [totalCatPages, catPage]);

  const paginatedCategories = paginatedData?.items || [];

  // Admin Config Local State
  const [reopenSlaPolicy, setReopenSlaPolicy] = useState("continue");
  const [reopenAssignmentPolicy, setReopenAssignmentPolicy] = useState("previous_engineer");
  const [autoCloseEnabled, setAutoCloseEnabled] = useState(true);
  const [autoCloseDays, setAutoCloseDays] = useState(5);
  const [ackSlaEnabled, setAckSlaEnabled] = useState(true);
  const [ackTargetMins, setAckTargetMins] = useState(15);

  // Business Hours State
  const [businessHoursMode, setBusinessHoursMode] = useState("24x7");
  const [bhStart, setBhStart] = useState("09:00");
  const [bhEnd, setBhEnd] = useState("18:00");
  const [bhDays, setBhDays] = useState<string[]>(["Mon", "Tue", "Wed", "Thu", "Fri"]);
  const [bhTimezone, setBhTimezone] = useState("Asia/Kolkata (IST +5:30)");

  useEffect(() => {
    if (adminConfig) {
      setReopenSlaPolicy(adminConfig.reopen_sla_policy || "continue");
      setReopenAssignmentPolicy(adminConfig.reopen_assignment_policy || "previous_engineer");
      setAutoCloseEnabled(adminConfig.auto_close_enabled ?? true);
      setAutoCloseDays(adminConfig.auto_close_days || 5);
      setAckSlaEnabled(adminConfig.acknowledgement_sla_enabled ?? true);
      setAckTargetMins(adminConfig.acknowledgement_target_minutes || 15);
      setBusinessHoursMode(adminConfig.default_business_hours_mode || "24x7");
      setBhStart(adminConfig.business_hours_start || "09:00");
      setBhEnd(adminConfig.business_hours_end || "18:00");
      if (adminConfig.business_days) {
        setBhDays(adminConfig.business_days.split(","));
      }
      if (adminConfig.timezone) {
        setBhTimezone(adminConfig.timezone);
      }
    }
  }, [adminConfig]);

  const toggleDay = (day: string) => {
    setBhDays(prev => 
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  };


  const handleSaveConfig = () => {
    updateAdminConfig.mutate({
      reopen_sla_policy: reopenSlaPolicy,
      reopen_assignment_policy: reopenAssignmentPolicy,
      auto_close_enabled: autoCloseEnabled,
      auto_close_days: Number(autoCloseDays),
      acknowledgement_sla_enabled: ackSlaEnabled,
      acknowledgement_target_minutes: Number(ackTargetMins),
      default_business_hours_mode: businessHoursMode,
      business_hours_start: bhStart,
      business_hours_end: bhEnd,
      business_days: bhDays.join(","),
      timezone: bhTimezone,
    });
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) {
      setCatError("Category name cannot be empty.");
      return;
    }
    if (trimmed.length < 2) {
      setCatError("Category name must be at least 2 characters.");
      return;
    }
    if (trimmed.length > 100) {
      setCatError("Category name cannot exceed 100 characters.");
      return;
    }

    // Client-side quick check against existing categories loaded in this organization
    const isDuplicate = categories?.some(
      (c) =>
        (!editingCat || c.id !== editingCat.id) &&
        c.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (isDuplicate) {
      setCatError("A category with this name already exists.");
      return;
    }

    setCatError("");
    if (editingCat) {
      updateCategory.mutate(
        { id: editingCat.id, updates: { name: trimmed } },
        {
          onSuccess: () => {
            setNewCatName("");
            setCatError("");
            setEditingCat(null);
            setIsAddCatOpen(false);
          },
          onError: (err: any) => {
            const msg =
              err?.response?.data?.message ||
              err?.response?.data?.detail ||
              "Failed to update category. Please ensure the name is unique and try again.";
            setCatError(msg);
          },
        }
      );
    } else {
      createCategory.mutate(
        { name: trimmed },
        {
          onSuccess: () => {
            setNewCatName("");
            setCatError("");
            setIsAddCatOpen(false);
          },
          onError: (err: any) => {
            const msg =
              err?.response?.data?.message ||
              err?.response?.data?.detail ||
              "Failed to create category. Please ensure the name is unique and try again.";
            setCatError(msg);
          },
        }
      );
    }
  };

  return (
    <div className="space-y-8 w-full pb-16">
      {/* Console Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            Admin System Configuration Console
          </h1>
          <p className="mt-1 text-[14px] text-[#69666D]">
            Manage database-driven incident workflows, dynamic categories, SLA policies, and auto-routing rules in real time.
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex space-x-2 border-b border-slate-200 overflow-x-auto pb-1">
        <button
          onClick={() => setActiveTab("categories")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg font-extrabold text-[13px] transition ${
            activeTab === "categories"
              ? "bg-brand-600 text-white shadow-xs"
              : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <FolderTree className="h-4 w-4" /> Categories
        </button>

        <button
          onClick={() => setActiveTab("incident_form")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg font-extrabold text-[13px] transition ${
            activeTab === "incident_form"
              ? "bg-brand-600 text-white shadow-xs"
              : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <Sliders className="h-4 w-4" /> Incident Form Configuration
        </button>
      </div>

      {/* TAB: INCIDENT FORM CONFIGURATION */}
      {activeTab === "incident_form" && <IncidentFormConfigTab />}

      {/* TAB 1: CATEGORIES */}
      {activeTab === "categories" && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-extrabold text-slate-900">Category Taxonomy</h3>
              <p className="text-[13px] text-slate-500 font-medium">Categories dynamically populate incident creation forms and routing rules.</p>
            </div>
            <button
              onClick={() => {
                setCatError("");
                setNewCatName("");
                setEditingCat(null);
                setIsAddCatOpen(true);
              }}
              className="inline-flex items-center gap-2 bg-brand-600 text-white px-4 py-2 rounded-lg text-[13px] font-bold shadow-sm hover:bg-brand-500 transition cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add Category
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {paginatedCategories.map((cat) => (
              <div key={cat.id} className="bg-white rounded-lg p-5 border border-slate-200 shadow-sm space-y-4 min-w-0">
                <div className="flex items-start justify-between border-b border-slate-100 pb-3 gap-3 min-w-0">
                  <div className="min-w-0 flex-1">
                    <span className="font-extrabold text-slate-900 text-[15px] truncate block" title={cat.name}>
                      {cat.name}
                    </span>
                    {cat.code && (
                      <span className="text-[11px] text-slate-400 font-semibold block mt-0.5">
                        Code: {cat.code}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    <button
                      onClick={() => {
                        setCatError("");
                        setEditingCat(cat);
                        setNewCatName(cat.name);
                        setIsAddCatOpen(true);
                      }}
                      className="text-slate-400 hover:text-[#1B45A8] hover:bg-blue-50 p-1.5 rounded-lg transition cursor-pointer"
                      title="Edit category"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => {
                        if (confirm(`Are you sure you want to delete category '${cat.name}'?`)) {
                          deleteCategory.mutate(cat.id, {
                            onError: (err: any) => {
                              alert(
                                err?.response?.data?.detail ||
                                `Failed to delete category '${cat.name}'.`
                              );
                            }
                          });
                        }
                      }}
                      className="text-slate-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded-lg transition cursor-pointer"
                      title="Delete category"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {totalCategories > 0 && (
            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-xs [&>div]:border-t-0">
              <PaginationControl
                currentPage={catPage}
                totalPages={totalCatPages}
                totalCount={totalCategories}
                pageSize={catPageSize}
                onPageChange={setCatPage}
                onPageSizeChange={(newSize) => {
                  setCatPageSize(newSize);
                  setCatPage(1);
                }}
                pageSizeOptions={[6, 10, 20, 50]}
                itemLabel="categories"
              />
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT CATEGORY MODAL */}
      {isAddCatOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-lg max-w-[460px] w-full p-6 shadow-2xl space-y-4 border border-gray-100">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-[15px] font-bold text-gray-900">
                {editingCat ? "Edit Category" : "Add Category"}
              </h3>
              <button
                onClick={() => {
                  setCatError("");
                  setEditingCat(null);
                  setIsAddCatOpen(false);
                }}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="space-y-4 text-[13px]">
              {catError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
                  <span>{catError}</span>
                </div>
              )}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-700">
                    Category Name <span className="text-red-500">*</span>
                  </label>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {newCatName.length}/100
                  </span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={100}
                  placeholder="e.g. Network Issues"
                  value={newCatName}
                  onChange={(e) => {
                    setNewCatName(e.target.value.slice(0, 100));
                    if (catError) setCatError("");
                  }}
                  className="w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] text-gray-900 focus:border-brand-500 focus:outline-none"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setCatError("");
                    setEditingCat(null);
                    setIsAddCatOpen(false);
                  }}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-[13px] font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createCategory.isPending || updateCategory.isPending}
                  className="rounded-lg bg-brand-600 px-4 py-2 text-[13px] font-bold text-white hover:bg-brand-500 cursor-pointer disabled:opacity-60"
                >
                  {editingCat
                    ? updateCategory.isPending
                      ? "Saving..."
                      : "Save Changes"
                    : createCategory.isPending
                    ? "Creating..."
                    : "Create Category"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
