import { useState, useMemo, useEffect } from "react";
import {
  useIncidentFormConfigBundle,
  useCreateIncidentFormField,
  useUpdateIncidentFormField,
  useDeleteIncidentFormField,
  useCreateIncidentConditionalRule,
  useUpdateIncidentConditionalRule,
  useDeleteIncidentConditionalRule,
  useUpdateIncidentReportedForOption,
  useCreateIncidentReportedForOption,
  useDeleteIncidentReportedForOption,
  type IncidentReportedForOption,
} from "../hooks/useIncidentFormConfig";
import {
  Plus, X, User, Users, Building2, Edit2, Trash2, Check, Settings2, AlertCircle
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useCustomerContextStore } from "../store/customerContextStore";
import { PaginationControl } from "./PaginationControl";

export function IncidentFormConfigTab() {
  const currentUser = useAuthStore((s) => s.user);
  const isCustomerUser = !!currentUser?.customer_id;
  const { selectedCustomerId } = useCustomerContextStore();

  const effectiveCustomerId = isCustomerUser
    ? currentUser?.customer_id
    : (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal" ? selectedCustomerId : undefined);

  // Unified Single API Bundle for Profile Cards, Fields & Conditional Rules scoped to effectiveCustomerId
  const { data: configBundle } = useIncidentFormConfigBundle(effectiveCustomerId);
  const fields = configBundle?.fields;
  const rules = configBundle?.conditional_rules;
  const reportedForOptions = configBundle?.reported_for_options;

  const createField = useCreateIncidentFormField(effectiveCustomerId);
  const updateField = useUpdateIncidentFormField(effectiveCustomerId);
  const deleteField = useDeleteIncidentFormField(effectiveCustomerId);

  // Add Field to Reported For Profile Modal State
  const [addFieldProfileKey, setAddFieldProfileKey] = useState<string | null>(null);
  const [profileNewFieldLabel, setProfileNewFieldLabel] = useState("");
  const [profileNewFieldType, setProfileNewFieldType] = useState("text");
  const [profileNewFieldOptions, setProfileNewFieldOptions] = useState("");
  const [profileFieldError, setProfileFieldError] = useState<string | null>(null);

  // Edit Profile Modal State
  const [editingProfileKey, setEditingProfileKey] = useState<string | null>(null);
  const [editProfileTitle, setEditProfileTitle] = useState("");
  const [editProfileDesc, setEditProfileDesc] = useState("");
  const [editProfileIsActive, setEditProfileIsActive] = useState(true);
  const [editProfileError, setEditProfileError] = useState("");

  // Add New Profile Card Modal State
  const [isAddProfileOpen, setIsAddProfileOpen] = useState(false);
  const [newProfileLabel, setNewProfileLabel] = useState("");
  const [newProfileDesc, setNewProfileDesc] = useState("");
  const [addProfileError, setAddProfileError] = useState("");

  // Edit Field Label State
  const [editingFieldItem, setEditingFieldItem] = useState<{ id?: string; name: string; label: string } | null>(null);
  const [editFieldLabelInput, setEditFieldLabelInput] = useState("");

  // Profile Descriptions state fallback
  const [profileDescriptions, setProfileDescriptions] = useState<Record<string, string>>({
    myself: "Employee logging for self",
    another_employee: "Logging on behalf of colleague",
    customer: "External client or customer",
  });

  // Conditional Rules & Reported For Options Mutation Hooks scoped to effectiveCustomerId
  const createRule = useCreateIncidentConditionalRule(effectiveCustomerId);
  const updateRule = useUpdateIncidentConditionalRule(effectiveCustomerId);
  const deleteRule = useDeleteIncidentConditionalRule(effectiveCustomerId);

  const updateReportedFor = useUpdateIncidentReportedForOption(effectiveCustomerId);
  const createReportedFor = useCreateIncidentReportedForOption(effectiveCustomerId);
  const deleteReportedFor = useDeleteIncidentReportedForOption(effectiveCustomerId);

  // Check if new profile name / title already exists (case-insensitive)
  const isDuplicateName = useMemo(() => {
    const trimmed = newProfileLabel.trim().toLowerCase();
    if (!trimmed) return false;
    const key = trimmed.replace(/[^a-z0-9_]/g, "_");

    if (["myself", "another employee", "customer"].includes(trimmed)) return true;
    if (["myself", "another_employee", "customer"].includes(key)) return true;

    return (reportedForOptions || []).some((o) => {
      const optLabel = (o.option_label || "").trim().toLowerCase();
      const optKey = (o.option_key || "").trim().toLowerCase();
      return (
        optLabel === trimmed ||
        optKey === key ||
        optKey === trimmed.replace(/\s+/g, "_") ||
        optKey.replace(/_/g, " ") === trimmed
      );
    });
  }, [newProfileLabel, reportedForOptions]);

  // Check if edited profile name / title conflicts with another profile
  const isEditDuplicateName = useMemo(() => {
    if (!editingProfileKey) return false;
    const trimmed = editProfileTitle.trim().toLowerCase();
    if (!trimmed) return false;

    return (reportedForOptions || []).some((o) => {
      if (o.option_key === editingProfileKey) return false;
      const optLabel = (o.option_label || "").trim().toLowerCase();
      const optKey = (o.option_key || "").trim().toLowerCase();
      return (
        optLabel === trimmed ||
        optKey === trimmed ||
        optKey === trimmed.replace(/\s+/g, "_")
      );
    });
  }, [editProfileTitle, editingProfileKey, reportedForOptions]);

  // Helper for Reported For Field Checkbox Toggles (maps internally to rules)
  const isReportedForFieldVisible = (triggerValue: string, targetField: string, defaultShow: boolean = false) => {
    if (!rules) return defaultShow;
    const existingRule = rules.find(
      (r) => r.trigger_field === "reported_for" && r.trigger_value === triggerValue && r.target_field === targetField
    );
    if (!existingRule) return defaultShow;
    return existingRule.action === "show";
  };

  const handleToggleReportedForField = (triggerValue: string, targetField: string, currentState: boolean) => {
    if (!rules) return;
    const existingRule = rules.find(
      (r) => r.trigger_field === "reported_for" && r.trigger_value === triggerValue && r.target_field === targetField
    );

    const newAction = currentState ? "hide" : "show";

    if (existingRule) {
      updateRule.mutate(
        {
          id: existingRule.id,
          payload: {
            rule_name: existingRule.rule_name,
            trigger_field: existingRule.trigger_field,
            trigger_value: existingRule.trigger_value,
            target_field: existingRule.target_field,
            action: newAction,
            priority_order: existingRule.priority_order,
            is_active: existingRule.is_active,
          },
        },
        {
          onError: (err: any) => {
            alert(err?.response?.data?.detail || "Failed to update field visibility.");
          },
        }
      );
    } else {
      createRule.mutate(
        {
          rule_name: `Auto Rule: ${triggerValue} -> ${newAction} ${targetField}`,
          trigger_field: "reported_for",
          trigger_value: triggerValue,
          target_field: targetField,
          action: newAction,
          priority_order: (rules.length || 0) + 1,
          is_active: true,
        },
        {
          onError: (err: any) => {
            alert(err?.response?.data?.detail || "Failed to set field visibility.");
          },
        }
      );
    }
  };

  // Get all field list for a particular profile card
  const getProfileFields = (profileKey: string) => {
    const baseFieldsMap: Record<string, { id?: string; name: string; label: string; isCustom?: boolean }[]> = {
      myself: [
        { name: "requester_name", label: "Requester Name" },
        { name: "requester_email", label: "Requester Email" },
        { name: "department", label: "Department" },
      ],
      another_employee: [
        { name: "requester_name", label: "Requester Name" },
        { name: "department", label: "Department" },
        { name: "requester_email", label: "Email" },
      ],
      customer: [
        { name: "customer_name", label: "Customer Name" },
        { name: "customer_email", label: "Customer Email" },
      ],
    };

    // Custom profiles start completely clean with 0 default fields
    const baseList = baseFieldsMap[profileKey] || [];
    // attach field IDs from database if available
    const baseListWithIds = baseList.map((b) => {
      const match = fields?.find((f) => f.field_name === b.name);
      return { ...b, id: match?.id, label: match?.field_label || b.label };
    });

    const baseNames = new Set(baseList.map((b) => b.name));

    // Find any extra rules created for this profile
    const extraFieldsFromRules: { id?: string; name: string; label: string; isCustom?: boolean }[] = [];
    rules
      ?.filter((r) => r.trigger_field === "reported_for" && r.trigger_value === profileKey)
      .forEach((r) => {
        if (profileKey === "customer" && (r.target_field === "organization" || r.target_field === "customer_organization")) {
          return;
        }
        if (!baseNames.has(r.target_field) && !extraFieldsFromRules.some((e) => e.name === r.target_field)) {
          const matchField = fields?.find((f) => f.field_name === r.target_field);
          extraFieldsFromRules.push({
            id: matchField?.id,
            name: r.target_field,
            label: matchField?.field_label || r.target_field.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
            isCustom: true,
          });
        }
      });

    return [...baseListWithIds, ...extraFieldsFromRules];
  };

  const handleConfirmAddFieldToProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addFieldProfileKey) return;

    if (!profileNewFieldLabel.trim()) return;

    let formattedName = profileNewFieldLabel.toLowerCase().trim().replace(/[^a-z0-9_]/g, "_");
    if (!formattedName) formattedName = `custom_field_${Date.now()}`;

    const isDuplicate = fields?.some(
      (f) =>
        !f.is_deleted &&
        (f.field_name.toLowerCase() === formattedName.toLowerCase() ||
         (f.field_label && f.field_label.trim().toLowerCase() === profileNewFieldLabel.trim().toLowerCase()))
    );

    if (isDuplicate) {
      setProfileFieldError("Field name already exists.");
      return;
    }

    setProfileFieldError(null);
    const parsedOptions = profileNewFieldType === "select"
      ? profileNewFieldOptions.split(",").map((o) => o.trim()).filter(Boolean)
      : undefined;

    createField.mutate(
      {
        field_name: formattedName,
        field_label: profileNewFieldLabel.trim(),
        field_type: profileNewFieldType,
        section: "details",
        width: "half",
        is_required: false,
        is_visible: true,
        options: parsedOptions,
        is_custom: true,
      },
      {
        onSuccess: () => {
          handleToggleReportedForField(addFieldProfileKey, formattedName, false);
          setAddFieldProfileKey(null);
          setProfileNewFieldLabel("");
          setProfileNewFieldOptions("");
          setSelectedExistingField("");
          setProfileFieldError(null);
        },
        onError: (err: any) => {
          const detail = err?.response?.data?.detail || "Field name already exists.";
          setProfileFieldError(detail.includes("already exists") ? "Field name already exists." : detail);
        },
      }
    );
  };

  // Profile Card Editing
  const handleOpenEditProfileModal = (key: string) => {
    const opt = reportedForOptions?.find(o => o.option_key === key);
    const defaultTitles: Record<string, string> = {
      myself: "Myself",
      another_employee: "Another Employee",
      customer: "Customer",
    };
    setEditingProfileKey(key);
    setEditProfileTitle(opt?.option_label || defaultTitles[key] || key.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()));
    setEditProfileDesc(profileDescriptions[key] || "");
    setEditProfileIsActive(opt?.is_active ?? true);
    setEditProfileError("");
  };

  const handleSaveProfileEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfileKey) return;
    const trimmed = editProfileTitle.trim();
    if (!trimmed) {
      setEditProfileError("Profile Name / Title is required.");
      return;
    }
    if (isEditDuplicateName) {
      setEditProfileError("A profile with this name or title already exists.");
      return;
    }

    setEditProfileError("");
    const opt = reportedForOptions?.find(o => o.option_key === editingProfileKey);

    if (opt) {
      updateReportedFor.mutate(
        {
          id: opt.id,
          payload: {
            option_label: trimmed,
            is_active: editProfileIsActive,
          },
        },
        {
          onSuccess: () => {
            setProfileDescriptions(prev => ({ ...prev, [editingProfileKey]: editProfileDesc }));
            setEditingProfileKey(null);
            setEditProfileError("");
          },
          onError: (err: any) => {
            setEditProfileError(err?.response?.data?.detail || "Failed to update profile option.");
          }
        }
      );
    } else {
      setProfileDescriptions(prev => ({ ...prev, [editingProfileKey]: editProfileDesc }));
      setEditingProfileKey(null);
      setEditProfileError("");
    }
  };

  // Field Edit
  const handleOpenEditFieldModal = (f: { id?: string; name: string; label: string }) => {
    setEditingFieldItem(f);
    setEditFieldLabelInput(f.label);
  };

  const handleSaveFieldLabel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFieldItem || !editFieldLabelInput.trim()) return;

    if (editingFieldItem.id) {
      updateField.mutate(
        { id: editingFieldItem.id, payload: { field_label: editFieldLabelInput } },
        {
          onSuccess: () => setEditingFieldItem(null),
          onError: (err: any) => alert(err?.response?.data?.detail || "Failed to rename field label.")
        }
      );
    } else {
      const match = fields?.find(f => f.field_name === editingFieldItem.name);
      if (match) {
        updateField.mutate(
          { id: match.id, payload: { field_label: editFieldLabelInput } },
          {
            onSuccess: () => setEditingFieldItem(null),
            onError: (err: any) => alert(err?.response?.data?.detail || "Failed to rename field label.")
          }
        );
      } else {
        setEditingFieldItem(null);
      }
    }
  };

  const handleDeleteFieldFromProfile = (
    profileKey: string,
    f: { id?: string; name: string; label: string; isCustom?: boolean }
  ) => {
    if (!confirm(`Are you sure you want to delete/remove "${f.label}" from this profile?`)) {
      return;
    }

    // 1. Check if a conditional rule exists for this field & profile key
    const existingRule = rules?.find(
      (r) => r.trigger_field === "reported_for" && r.trigger_value === profileKey && r.target_field === f.name
    );

    if (existingRule) {
      deleteRule.mutate(existingRule.id);
    } else {
      createRule.mutate({
        rule_name: `Auto Hide Rule: ${profileKey} -> hide ${f.name}`,
        trigger_field: "reported_for",
        trigger_value: profileKey,
        target_field: f.name,
        action: "hide",
        priority_order: (rules?.length || 0) + 1,
        is_active: true,
      });
    }

    // 2. If it is a custom created field or in database, also delete field if ID present
    if (f.id && (f.isCustom || f.name.startsWith("custom_") || f.name === "phone_number")) {
      deleteField.mutate(f.id);
    }
  };

  const handleConfirmAddProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newProfileLabel.trim();
    if (!trimmed) {
      setAddProfileError("Profile Name / Title is required.");
      return;
    }

    if (isDuplicateName) {
      setAddProfileError("A profile with this name or title already exists.");
      return;
    }

    let formattedKey = trimmed.toLowerCase().replace(/[^a-z0-9_]/g, "_");
    if (!formattedKey) formattedKey = `profile_${Date.now()}`;

    setAddProfileError("");
    createReportedFor.mutate(
      {
        option_key: formattedKey,
        option_label: trimmed,
        option_icon: "User",
        is_active: true,
        display_order: (reportedForOptions?.length || 0) + 1,
      },
      {
        onSuccess: () => {
          if (newProfileDesc.trim()) {
            setProfileDescriptions((prev) => ({
              ...prev,
              [formattedKey]: newProfileDesc.trim(),
            }));
          }
          setIsAddProfileOpen(false);
          setNewProfileLabel("");
          setNewProfileDesc("");
          setAddProfileError("");
        },
        onError: (err: any) => {
          setAddProfileError(err?.response?.data?.detail || "Failed to create profile option.");
        },
      }
    );
  };

  const handleDeleteProfile = (optId: string, label: string) => {
    if (!confirm(`Are you sure you want to delete the "${label}" profile option?`)) {
      return;
    }
    deleteReportedFor.mutate(optId, {
      onError: (err: any) => {
        alert(err?.response?.data?.detail || "Failed to delete profile option.");
      }
    });
  };

  // Deduplicate and filter out "myself" so only configurable profiles show as cards
  const profileCardsToRender = useMemo(() => {
    return Array.from(
      new Map(
        (reportedForOptions && reportedForOptions.length > 0
          ? reportedForOptions
          : [
              { id: "2", option_key: "another_employee", option_label: "Another Employee", is_active: true, display_order: 2 },
              { id: "3", option_key: "customer", option_label: "Customer", is_active: true, display_order: 3 },
            ]
        )
          .filter((o) => o.option_key !== "myself")
          .map((o) => [o.option_key, o])
      ).values()
    );
  }, [reportedForOptions]);

  // Profile Cards Pagination State
  const [profilePage, setProfilePage] = useState(1);
  const [profilePageSize, setProfilePageSize] = useState(10);

  const totalProfiles = profileCardsToRender.length;
  const totalProfilePages = Math.max(1, Math.ceil(totalProfiles / profilePageSize));

  useEffect(() => {
    if (profilePage > totalProfilePages) {
      setProfilePage(totalProfilePages);
    }
  }, [totalProfilePages, profilePage]);

  const paginatedProfileCards = useMemo(() => {
    const start = (profilePage - 1) * profilePageSize;
    return profileCardsToRender.slice(start, start + profilePageSize);
  }, [profileCardsToRender, profilePage, profilePageSize]);

  return (
    <div className="space-y-6">
      {/* Top Header Row with Add Profile Card Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
        <div>
          <h3 className="text-sm font-extrabold text-slate-800">
            Incident Form Configuration
          </h3>
          <p className="text-xs text-slate-500 font-medium">
            Configure dynamic fields, custom inputs, and profiles displayed in the Create Incident form.
          </p>
        </div>
        <button
          onClick={() => {
            setAddProfileError("");
            setNewProfileLabel("");
            setNewProfileDesc("");
            setIsAddProfileOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-600 hover:bg-brand-500 text-white rounded-lg text-xs font-bold shadow-xs transition cursor-pointer active:scale-95"
        >
          <Plus className="h-4 w-4" /> Add Profile Card
        </button>
      </div>

      {/* REPORTED FOR CONFIGURATION (DYNAMIC CARDS) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {paginatedProfileCards.map((opt) => {
          const profileFields = getProfileFields(opt.option_key);
          const cardTitle = opt.option_label || opt.option_key;
          const cardDesc = profileDescriptions[opt.option_key] || (
            opt.option_key === "another_employee" ? "Logging on behalf of colleague" :
            opt.option_key === "customer" ? "External client or customer" :
            `Configured fields for ${cardTitle}`
          );
          const isBuiltIn = opt.option_key === "another_employee" || opt.option_key === "customer";
          const iconBg = opt.option_key === "another_employee"
            ? "bg-blue-50 text-blue-600"
            : opt.option_key === "customer"
            ? "bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]"
            : "bg-purple-50 text-purple-600";

          const IconComponent = opt.option_key === "another_employee"
            ? Users
            : opt.option_key === "customer"
            ? Building2
            : User;

          return (
            <div key={opt.option_key} className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between hover:shadow-md transition">
              <div>
                <div className="p-5 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`p-2.5 rounded-lg ${iconBg}`}>
                      <IconComponent className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-sm">{cardTitle}</h4>
                      <p className="text-[11px] text-slate-500 font-medium">{cardDesc}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleOpenEditProfileModal(opt.option_key)}
                      title="Edit Card Configuration"
                      className="p-1.5 text-slate-400 hover:text-brand-600 hover:bg-white rounded-lg transition cursor-pointer"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    {!isBuiltIn && opt.id && (
                      <button
                        onClick={() => handleDeleteProfile(opt.id, cardTitle)}
                        title="Delete Profile Card"
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-white rounded-lg transition cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {opt.id && (
                      <button
                        onClick={() => updateReportedFor.mutate({ id: opt.id, payload: { is_active: !opt.is_active } })}
                        className={`px-2.5 py-1 rounded-lg font-extrabold text-[10px] cursor-pointer transition ${
                          opt.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-400"
                        }`}
                      >
                        {opt.is_active ? "Active" : "Disabled"}
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                      Fields to display
                    </h5>
                    <button
                      onClick={() => {
                        setAddFieldProfileKey(opt.option_key);
                        setAddFieldMode("existing");
                        setSelectedExistingField("");
                        setProfileNewFieldLabel("");
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-600 hover:text-brand-700 cursor-pointer bg-brand-50 hover:bg-brand-100 px-2 py-0.5 rounded-lg transition"
                    >
                      <Plus className="h-3 w-3" /> Add Field
                    </button>
                  </div>

                  {profileFields.length === 0 ? (
                    <div className="py-6 px-4 text-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50">
                      <p className="text-xs font-semibold text-slate-500">No fields configured yet</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Click &ldquo;+ Add Field&rdquo; above to display fields on this card.</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {profileFields.map((f) => (
                        <div key={f.name} className="flex items-center justify-between group py-1.5 px-2 rounded-lg hover:bg-slate-50 transition">
                          <label className="flex items-center gap-3 cursor-pointer text-xs font-bold text-slate-800 flex-1">
                            <input
                              type="checkbox"
                              checked={isReportedForFieldVisible(opt.option_key, f.name, isBuiltIn)}
                              onChange={() => handleToggleReportedForField(opt.option_key, f.name, isReportedForFieldVisible(opt.option_key, f.name, isBuiltIn))}
                              className="rounded text-brand-600 focus:ring-brand-500 h-4 w-4 cursor-pointer"
                            />
                            <span>{f.label}</span>
                          </label>
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                            <button
                              onClick={() => handleOpenEditFieldModal(f)}
                              title="Edit Field Label"
                              className="p-1 text-slate-400 hover:text-brand-600 hover:bg-slate-200/50 rounded transition cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteFieldFromProfile(opt.option_key, f)}
                              title="Remove Field"
                              className="p-1 text-slate-400 hover:text-red-600 hover:bg-slate-100 rounded transition cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="p-4 bg-slate-50/50 border-t border-slate-100 text-[11px] text-slate-400 font-medium">
                {opt.option_key === "another_employee"
                  ? "Enables internal employee lookup dropdown."
                  : opt.option_key === "customer"
                  ? "Collects external customer contact details."
                  : `Custom profile fields for ${cardTitle}.`}
              </div>
            </div>
          );
        })}
      </div>

      {totalProfiles > 0 && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-xs [&>div]:border-t-0">
          <PaginationControl
            currentPage={profilePage}
            totalPages={totalProfilePages}
            totalCount={totalProfiles}
            pageSize={profilePageSize}
            onPageChange={setProfilePage}
            onPageSizeChange={(newSize) => {
              setProfilePageSize(newSize);
              setProfilePage(1);
            }}
            pageSizeOptions={[6, 10, 20, 50]}
            itemLabel="profile cards"
          />
        </div>
      )}

      {/* Modal 1: Edit Profile Card Modal */}
      {editingProfileKey && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                <Edit2 className="h-5 w-5 text-brand-600" /> Edit Profile Card
              </h3>
              <button onClick={() => setEditingProfileKey(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfileEdit} className="space-y-4 text-[13px]">
              {(editProfileError || isEditDuplicateName) && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
                  <span>{editProfileError || "A profile with this name or title already exists."}</span>
                </div>
              )}
              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Profile Card Title *</label>
                <input
                  type="text"
                  maxLength={20}
                  value={editProfileTitle}
                  onChange={(e) => {
                    setEditProfileTitle(e.target.value.slice(0, 20));
                    if (editProfileError) setEditProfileError("");
                  }}
                  className={`w-full rounded-lg border px-3 py-2 text-[13px] font-semibold text-slate-800 outline-none transition ${
                    isEditDuplicateName
                      ? "border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/20"
                      : "border-slate-300 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  }`}
                  required
                />
                {isEditDuplicateName && (
                  <p className="text-[11px] text-red-500 font-bold mt-1">
                    Profile name/title already exists. Please choose a unique name.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Profile Subtitle / Description</label>
                <input
                  type="text"
                  maxLength={50}
                  value={editProfileDesc}
                  onChange={(e) => setEditProfileDesc(e.target.value.slice(0, 50))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-semibold text-slate-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  placeholder="e.g. Employee logging for self"
                />
              </div>

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Status</label>
                <div className="flex items-center gap-4 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-[13px] font-bold text-slate-800">
                    <input
                      type="radio"
                      name="profile_status"
                      checked={editProfileIsActive === true}
                      onChange={() => setEditProfileIsActive(true)}
                      className="text-brand-600 focus:ring-brand-500"
                    />
                    <span>Active</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-[13px] font-bold text-slate-800">
                    <input
                      type="radio"
                      name="profile_status"
                      checked={editProfileIsActive === false}
                      onChange={() => setEditProfileIsActive(false)}
                      className="text-brand-600 focus:ring-brand-500"
                    />
                    <span>Disabled</span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingProfileKey(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!editProfileTitle.trim() || isEditDuplicateName || updateReportedFor.isPending}
                  className="px-5 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-[13px] font-extrabold text-white shadow-xs cursor-pointer disabled:opacity-40"
                >
                  {updateReportedFor.isPending ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Edit Field Label Modal */}
      {editingFieldItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                <Edit2 className="h-5 w-5 text-brand-600" /> Edit Field Label
              </h3>
              <button onClick={() => setEditingFieldItem(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveFieldLabel} className="space-y-4 text-[13px]">
              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Field Label *</label>
                <input
                  type="text"
                  maxLength={20}
                  value={editFieldLabelInput}
                  onChange={(e) => setEditFieldLabelInput(e.target.value.slice(0, 20))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-semibold text-slate-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  required
                  autoFocus
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Internal key: <code className="bg-slate-100 px-1 rounded">{editingFieldItem.name}</code>
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingFieldItem(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!editFieldLabelInput.trim() || updateField.isPending}
                  className="px-5 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-[13px] font-extrabold text-white shadow-xs cursor-pointer disabled:opacity-40"
                >
                  {updateField.isPending ? "Updating..." : "Save Field Label"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Add Field to Profile */}
      {addFieldProfileKey && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-900 text-[15px] capitalize">
                Add Field To {addFieldProfileKey.replace(/_/g, " ")} Profile
              </h3>
              <button onClick={() => { setAddFieldProfileKey(null); setProfileFieldError(null); }} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmAddFieldToProfile} className="space-y-4 text-[13px]">
              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Field Label / Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Employee ID, Work Location, Phone Number"
                  value={profileNewFieldLabel}
                  maxLength={20}
                  onChange={(e) => {
                    setProfileNewFieldLabel(e.target.value.slice(0, 20));
                    if (profileFieldError) setProfileFieldError(null);
                  }}
                  className={`w-full rounded-lg border px-3 py-2 text-[13px] font-semibold text-slate-800 outline-none focus:ring-2 ${
                    profileFieldError
                      ? "border-red-500 focus:border-red-500 focus:ring-red-500/20"
                      : "border-slate-300 focus:border-brand-500 focus:ring-brand-500/20"
                  }`}
                  required
                  autoFocus
                />
                {profileFieldError && (
                  <p className="mt-1 text-xs text-red-600 font-semibold">
                    {profileFieldError}
                  </p>
                )}
                <p className="text-[11px] text-slate-400 mt-1">
                  Type the name of the new field you want to collect for this profile.
                </p>
              </div>

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Field Input Type</label>
                <select
                  value={profileNewFieldType}
                  onChange={(e) => setProfileNewFieldType(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-semibold text-slate-800 outline-none cursor-pointer"
                >
                  <option value="text">Text Input</option>
                  <option value="textarea">Textarea (Multi-line)</option>
                  <option value="select">Dropdown Select</option>
                  <option value="number">Number Input</option>
                  <option value="email">Email Address</option>
                  <option value="date">Date Picker</option>
                </select>
              </div>

              {profileNewFieldType === "select" && (
                <div>
                  <label className="block text-[13px] font-bold text-slate-700 mb-1">Dropdown Options (Comma-separated)</label>
                  <input
                    type="text"
                    placeholder="e.g. Option A, Option B, Option C"
                    value={profileNewFieldOptions}
                    onChange={(e) => setProfileNewFieldOptions(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-semibold text-slate-800 outline-none"
                    required
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setAddFieldProfileKey(null);
                    setProfileFieldError(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!profileNewFieldLabel.trim() || createField.isPending}
                  className="px-5 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-[13px] font-extrabold text-white shadow-xs cursor-pointer disabled:opacity-40"
                >
                  {createField.isPending ? "Adding..." : "Add Field to Profile"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 4: Add New Profile Card */}
      {isAddProfileOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                <Plus className="h-5 w-5 text-brand-600" /> Add Profile Card
              </h3>
              <button
                onClick={() => {
                  setIsAddProfileOpen(false);
                  setAddProfileError("");
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmAddProfile} className="space-y-4 text-[13px]">
              {(addProfileError || isDuplicateName) && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
                  <span>{addProfileError || "A profile with this name or title already exists."}</span>
                </div>
              )}

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Profile Name / Title *</label>
                <input
                  type="text"
                  placeholder="e.g. Vendor, Contractor, Partner"
                  value={newProfileLabel}
                  maxLength={20}
                  onChange={(e) => {
                    setNewProfileLabel(e.target.value.slice(0, 20));
                    if (addProfileError) setAddProfileError("");
                  }}
                  className={`w-full rounded-lg border px-3 py-2 text-[13px] font-semibold text-slate-800 outline-none transition ${
                    isDuplicateName
                      ? "border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/20"
                      : "border-slate-300 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                  }`}
                  required
                  autoFocus
                />
                {isDuplicateName ? (
                  <p className="text-[11px] text-red-500 font-bold mt-1">
                    Profile name/title already exists. Please choose a unique name.
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-400 mt-1">
                    Will appear as an option in the Reported For dropdown on incident creation.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[13px] font-bold text-slate-700 mb-1">Description / Subtitle</label>
                <input
                  type="text"
                  placeholder="e.g. Third-party vendor or external contractor"
                  value={newProfileDesc}
                  maxLength={50}
                  onChange={(e) => setNewProfileDesc(e.target.value.slice(0, 50))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-semibold text-slate-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddProfileOpen(false);
                    setAddProfileError("");
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-[13px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newProfileLabel.trim() || isDuplicateName || createReportedFor.isPending}
                  className="px-5 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-[13px] font-extrabold text-white shadow-xs cursor-pointer disabled:opacity-40"
                >
                  {createReportedFor.isPending ? "Creating..." : "Create Profile Card"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


