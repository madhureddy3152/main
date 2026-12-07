
import { useState } from "react";
import { 
  useSupportLevels, 
  useCreateSupportLevel, 
  useUpdateSupportLevel, 
  useDeleteSupportLevel,
  type SupportLevelItem 
} from "../hooks/useSupportLevels";
import { PaginationControl } from "./PaginationControl";
import { 
  Plus, 
  Edit2, 
  Trash2, 
  AlertCircle, 
  CheckCircle, 
  Layers, 
  ShieldAlert,
  Info
} from "lucide-react";

const PRESET_COLORS = [
  { name: "Slate Gray", value: "#64748B" },
  { name: "Brand Blue (L1)", value: "#3B82F6" },
  { name: "Purple (L2)", value: "#8B5CF6" },
  { name: "Pink / Magenta (L3)", value: "#EC4899" },
  { name: "Sky Blue (L4)", value: "#5CBFED" },
  { name: "Emerald (Operations)", value: "#10B981" },
  { name: "Indigo (Cloud/DevOps)", value: "#6366F1" },
  { name: "Red (Major Incident)", value: "#EF4444" },
];

function formatTooltipText(text?: string | null, maxWordLength = 40): string | undefined {
  if (!text) return undefined;
  return text.replace(new RegExp(`(\\S{${maxWordLength}})`, "g"), "$1\n");
}

export function SupportLevelsTab() {
  const { data: levels, isLoading } = useSupportLevels(false);
  const createMutation = useCreateSupportLevel();
  const updateMutation = useUpdateSupportLevel();
  const deleteMutation = useDeleteSupportLevel();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const totalLevels = levels?.length || 0;
  const totalPages = Math.ceil(totalLevels / pageSize) || 1;
  const paginatedLevels = levels?.slice((page - 1) * pageSize, page * pageSize) || [];

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingLevel, setEditingLevel] = useState<SupportLevelItem | null>(null);

  // Form State
  const [levelCode, setLevelCode] = useState("");
  const [levelName, setLevelName] = useState("");
  const [description, setDescription] = useState("");
  const [badgeColor, setBadgeColor] = useState("#3B82F6");
  const [isActive, setIsActive] = useState(true);

  // Error Alert State
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const openAddModal = () => {
    setEditingLevel(null);
    setLevelCode("");
    setLevelName("");
    setDescription("");
    setBadgeColor("#3B82F6");
    setIsActive(true);
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const openEditModal = (level: SupportLevelItem) => {
    setEditingLevel(level);
    setLevelCode(level.level_code);
    setLevelName(level.level_name);
    setDescription(level.description || "");
    setBadgeColor(level.badge_color || "#3B82F6");
    setIsActive(level.is_active);
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!levelCode.trim() || !levelName.trim()) {
      setErrorMessage("Level Code and Level Name are required.");
      return;
    }

    if (!/^[a-zA-Z]+[0-9]+$/.test(levelCode.trim())) {
      setErrorMessage("Level Code must be formatted like L1, L2, L3, A1, A2 (letters followed by numbers).");
      return;
    }

    if (levelCode.trim().length > 20) {
      setErrorMessage("Level Code must not exceed 20 characters.");
      return;
    }

    if (levelName.trim().length > 35) {
      setErrorMessage("Level Name must not exceed 35 characters.");
      return;
    }

    try {
      if (editingLevel) {
        await updateMutation.mutateAsync({
          id: editingLevel.id,
          payload: {
            level_code: levelCode.trim().toUpperCase(),
            level_name: levelName.trim(),
            description: description.trim() || undefined,
            badge_color: badgeColor,
            is_active: isActive,
          },
        });
      } else {
        await createMutation.mutateAsync({
          level_code: levelCode.trim().toUpperCase(),
          level_name: levelName.trim(),
          description: description.trim() || undefined,
          badge_color: badgeColor,
          is_active: isActive,
        });
      }
      setIsModalOpen(false);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || "Failed to save Support Level.";
      setErrorMessage(msg);
    }
  };

  const handleToggleActive = async (level: SupportLevelItem) => {
    try {
      await updateMutation.mutateAsync({
        id: level.id,
        payload: { is_active: !level.is_active },
      });
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to update status.");
    }
  };

  const handleDelete = async (level: SupportLevelItem) => {
    if (level.assigned_groups_count > 0) {
      alert(
        `Cannot delete Support Level '${level.level_code}' because it is assigned to ${level.assigned_groups_count} group(s). Please change the support level of these groups or transfer their incidents to another group before deleting.`
      );
      return;
    }

    if (!confirm(`Are you sure you want to delete Support Level '${level.level_code} - ${level.level_name}'?`)) {
      return;
    }

    try {
      await deleteMutation.mutateAsync(level.id);
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to delete Support Level.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header matching ITSM standard */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-[15px] font-extrabold text-slate-900 flex items-center gap-2 tracking-tight">
            <Layers className="h-5 w-5 text-brand-600" />
            Support Level Configuration
          </h2>
          <p className="text-[13px] text-slate-500 font-medium mt-1">
            Manage custom support levels (L1, L2, L3, A1, A2, etc.). All assignment groups dynamically consume these active support tiers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-3.5 py-2 text-[13px] font-bold text-white shadow-2xs transition cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4" /> Add Support Level
          </button>
        </div>
      </div>

      {/* Main Support Level Table */}
      <div className="bg-white rounded-lg shadow-2xs border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
          <div>
            <h3 className="font-extrabold text-slate-900 text-[15px]">Configured Support Levels ({levels?.length || 0})</h3>
            <p className="text-[13px] text-slate-500 mt-0.5">Active support tiers for escalations and assignment routing.</p>
          </div>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-[13px] text-slate-500">
            <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-solid border-[#1B45A8] border-r-transparent mb-2" />
            <p>Loading support levels...</p>
          </div>
        ) : !levels || levels.length === 0 ? (
          <div className="p-12 text-center">
            <ShieldAlert className="h-10 w-10 text-slate-400 mx-auto mb-3" />
            <h4 className="text-[15px] font-bold text-slate-800">No Support Levels Configured</h4>
            <p className="text-[13px] text-slate-500 mt-1 max-w-sm mx-auto">
              Click 'Add Support Level' to define custom support tiers for your organization.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50 text-[13px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="py-3.5 pl-6 pr-3 text-left whitespace-nowrap">Code</th>
                  <th scope="col" className="px-3 py-3.5 text-left whitespace-nowrap">Level Name</th>
                  <th scope="col" className="px-3 py-3.5 text-left min-w-[180px]">Description</th>
                  <th scope="col" className="px-3 py-3.5 text-center whitespace-nowrap">Assigned Groups</th>
                  <th scope="col" className="px-3 py-3.5 text-center whitespace-nowrap">Status</th>
                  <th scope="col" className="py-3.5 pr-6 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white text-[13px]">
                {paginatedLevels.map((level) => (
                  <tr key={level.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="whitespace-nowrap py-4 pl-6 pr-3 text-[13px]">
                      <span
                        className="inline-flex items-center px-2.5 py-1 rounded-md text-[12px] font-bold text-white bg-slate-800 shadow-2xs font-mono whitespace-nowrap"
                        style={level.badge_color ? { backgroundColor: level.badge_color } : undefined}
                        title={level.level_code}
                      >
                        {level.level_code}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-[13px] font-bold text-slate-900">
                      {level.level_name}
                    </td>
                    <td
                      className="px-3 py-4 text-[13px] text-slate-600 max-w-xs truncate"
                      title={formatTooltipText(level.description)}
                    >
                      {level.description || "No description provided."}
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-[13px] text-center font-extrabold text-slate-700">
                      <span className={`px-2.5 py-0.5 rounded-md text-[13px] font-bold ${level.assigned_groups_count > 0 ? "bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]" : "bg-slate-100 text-slate-500"}`}>
                        {level.assigned_groups_count} Group{level.assigned_groups_count === 1 ? "" : "s"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-[13px] text-center">
                      <button
                        onClick={() => handleToggleActive(level)}
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[13px] font-bold transition cursor-pointer ${
                          level.is_active
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                            : "bg-slate-100 text-slate-500 border border-slate-200 hover:bg-slate-200"
                        }`}
                      >
                        {level.is_active ? <CheckCircle className="h-3.5 w-3.5 text-emerald-600" /> : <AlertCircle className="h-3.5 w-3.5 text-slate-400" />}
                        {level.is_active ? "Active" : "Inactive"}
                      </button>
                    </td>
                    <td className="whitespace-nowrap py-4 pr-6 text-right text-[13px] font-medium">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => openEditModal(level)}
                          className="p-1.5 rounded-lg text-slate-600 hover:text-[#1B45A8] hover:bg-slate-100 transition cursor-pointer"
                          title="Edit Support Level"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(level)}
                          className="p-1.5 rounded-lg text-slate-600 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Delete Support Level"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <PaginationControl
              currentPage={page}
              totalPages={totalPages}
              totalCount={totalLevels}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(newSize) => {
                setPageSize(newSize);
                setPage(1);
              }}
              itemLabel="support levels"
            />
          </>
        )}
      </div>

      {/* Add / Edit Support Level Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
              <div>
                <h3 className="text-[15px] font-black text-slate-900">
                  {editingLevel ? "Edit Support Level" : "Add New Support Level"}
                </h3>
                <p className="text-[13px] text-slate-500 font-medium mt-0.5">
                  Configure support tier code, name, and color badge.
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
              >
                &times;
              </button>
            </div>

            {errorMessage && (
              <div className="mb-4 rounded-lg bg-red-50 p-3 text-[13px] font-bold text-red-700 border border-red-200 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-[13px] font-extrabold text-slate-700 mb-1">
                  Level Code <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={10}
                  placeholder="e.g., L1, L2, L3, A1, A2"
                  value={levelCode}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                    setLevelCode(clean);
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    const pasted = e.clipboardData.getData("text").replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 10);
                    setLevelCode(pasted);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] focus:ring-2 focus:ring-[#1B45A8]/20 font-mono"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[13px] font-extrabold text-slate-700">
                    Level Name <span className="text-red-500">*</span>
                  </label>
                  <span className={`text-[11px] font-extrabold ${levelName.length >= 35 ? "text-[#1B45A8] font-black" : "text-slate-400"}`}>
                    {levelName.length}/35 max
                  </span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={35}
                  placeholder="e.g., Service Desk"
                  value={levelName}
                  onChange={(e) => setLevelName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-bold text-slate-900 focus:border-[#1B45A8] focus:ring-2 focus:ring-[#1B45A8]/20"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[13px] font-extrabold text-slate-700">
                    Description
                  </label>
                  <span className={`text-[11px] font-extrabold ${description.length >= 200 ? "text-[#1B45A8] font-black" : "text-slate-400"}`}>
                    {description.length}/200 max
                  </span>
                </div>
                <textarea
                  rows={2}
                  maxLength={200}
                  placeholder="Responsibilities, scope, and escalation criteria for this tier..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value.slice(0, 200))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px] text-slate-900 focus:border-[#1B45A8] focus:ring-2 focus:ring-[#1B45A8]/20 break-words"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 text-[13px] font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8]"
                  />
                  <span>Enable Support Level (Active for selection)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4 mt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                  className="rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-5 py-2 text-[13px] font-bold text-white shadow-2xs transition cursor-pointer disabled:opacity-50"
                >
                  {createMutation.isPending || updateMutation.isPending ? "Saving..." : editingLevel ? "Update Support Level" : "Create Support Level"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
