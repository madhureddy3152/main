import { Fragment, useState, useEffect, useRef } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X, Search, UserCheck, Paperclip, AlertCircle } from "lucide-react";
import { useCreateIncident, useUploadAttachment } from "../hooks/useIncidents";
import { useAuthStore } from "../store/authStore";
import { useUsers, type UserAdmin } from "../hooks/useUsers";
import { useCategories, useSubCategories } from "../hooks/useCategories";
import { useCustomers, type CustomerDTO } from "../hooks/useCustomers";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { api } from "../lib/api";
import { getUserTierInfo } from "../utils/roleUtils";
import { CategoryCombobox } from "./CategoryCombobox";
import {
  useIncidentFormConfigBundle,
} from "../hooks/useIncidentFormConfig";

interface CreateIncidentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCategory?: string;
}

export function CreateIncidentModal({ isOpen, onClose, initialCategory }: CreateIncidentModalProps) {
  const currentUser = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(currentUser);
  const { data: customers } = useCustomers();
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");

  const effectiveFormCustomerId = tierInfo.isCustomerAdmin || currentUser?.customer_id
    ? currentUser?.customer_id
    : (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal" ? selectedCustomerId : undefined);

  // Single Unified DB Form Configuration Hook scoped to active customer tenant
  const { data: formConfigBundle } = useIncidentFormConfigBundle(effectiveFormCustomerId);
  const dbFields = formConfigBundle?.fields;
  const dbRules = formConfigBundle?.conditional_rules;
  const dbMatrix = formConfigBundle?.priority_matrix;
  const dbReportedForOpts = formConfigBundle?.reported_for_options;

  // Reported For Dropdown State ("myself" | "another_employee")
  const [reportedForType, setReportedForType] = useState<string>("myself");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState<UserAdmin | null>(null);
  const [isSearchFocused, setIsSearchFocused] = useState(false);

  // Custom On Behalf Of State (Optional Name, Email, Phone, Department)
  const [onBehalfName, setOnBehalfName] = useState("");
  const [onBehalfEmail, setOnBehalfEmail] = useState("");
  const [onBehalfPhone, setOnBehalfPhone] = useState("");
  const [onBehalfDepartment, setOnBehalfDepartment] = useState("");
  const [onBehalfEmailError, setOnBehalfEmailError] = useState("");

  // Customer Form State
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerOrg, setCustomerOrg] = useState("");

  // Form Fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Input refs for auto-focusing on invalid fields
  const titleRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  const impactRef = useRef<HTMLSelectElement>(null);
  const urgencyRef = useRef<HTMLSelectElement>(null);
  const onBehalfNameRef = useRef<HTMLInputElement>(null);
  const onBehalfEmailRef = useRef<HTMLInputElement>(null);
  const customerNameRef = useRef<HTMLInputElement>(null);
  const customerEmailRef = useRef<HTMLInputElement>(null);

  // Prefill customer for customer users
  useEffect(() => {
    if (currentUser?.customer_id && !selectedCustomerId) {
      setSelectedCustomerId(currentUser.customer_id);
    }
  }, [currentUser, selectedCustomerId]);

  const [impact, setImpact] = useState<string>("");
  const [urgency, setUrgency] = useState<string>("");
  const [priority, setPriority] = useState<string>("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Dynamic Custom Field State e.g. { serial_number: "ABC-123" }
  const [customValues, setCustomValues] = useState<Record<string, any>>({});

  const createIncident = useCreateIncident();
  const uploadAttachment = useUploadAttachment();
  const modalUsersCustomerId = effectiveFormCustomerId || (currentUser?.customer_id ? currentUser.customer_id : "msp_internal");
  const { data: users } = useUsers({ customer_id: modalUsersCustomerId });
  const { data: categories } = useCategories();

  const isSupportStaff = !tierInfo.isEndUser && (
    tierInfo.isIncidentAgent ||
    tierInfo.isManager ||
    tierInfo.isCustomerAdmin ||
    tierInfo.isAdmin ||
    tierInfo.isL1Agent ||
    tierInfo.isL2Engineer ||
    tierInfo.isL3Engineer
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const { data: assignmentGroups = [] } = useAssignmentGroups(
    effectiveFormCustomerId ? { customer_id: effectiveFormCustomerId } : undefined
  );

  // Fresh start on modal open: reset all fields, no defaulted another employee or customer
  useEffect(() => {
    if (isOpen) {
      setReportedForType("myself");
      setEmployeeSearch("");
      setSelectedEmployee(null);
      setIsSearchFocused(false);
      setOnBehalfName("");
      setOnBehalfEmail("");
      setOnBehalfPhone("");
      setOnBehalfDepartment("");
      setOnBehalfEmailError("");
      setCustomerName("");
      setCustomerEmail("");
      setCustomerOrg("");
      setTitle("");
      setDescription("");
      setErrors({});
      if (!initialCategory) {
        setSelectedCategoryId("");
      }
      setImpact("");
      setUrgency("");
      setPriority("");
      setSelectedFile(null);
      setSelectedGroupId("");
      setCustomValues({});
      if (!currentUser?.customer_id) {
        setSelectedCustomerId("");
      }
    }
  }, [isOpen, initialCategory, currentUser?.customer_id]);

  useEffect(() => {
    if (isOpen && initialCategory && categories && categories.length > 0) {
      const match = categories.find(
        (c) =>
          c.name.toLowerCase() === initialCategory.toLowerCase() ||
          c.name.toLowerCase().includes(initialCategory.toLowerCase()) ||
          initialCategory.toLowerCase().includes(c.name.toLowerCase())
      );
      if (match) {
        setSelectedCategoryId(match.id);
      }
    }
  }, [isOpen, initialCategory, categories]);

  // Auto-calculate Priority based on DB Priority Matrix
  useEffect(() => {
    if (!impact || !urgency) {
      setPriority("");
      return;
    }
    if (dbMatrix && dbMatrix.length > 0) {
      const match = dbMatrix.find(
        (m) =>
          m.impact.toLowerCase() === impact.toLowerCase() &&
          m.urgency.toLowerCase() === urgency.toLowerCase()
      );
      if (match) {
        setPriority(match.priority);
        return;
      }
    }
    // Fallback if matrix is loading
    if (impact === "High" && urgency === "High") setPriority("P1 - Critical");
    else if (impact === "High" || urgency === "High") setPriority("P2 - High");
    else if (impact === "Medium" && urgency === "Medium") setPriority("P3 - Moderate");
    else if (impact && urgency) setPriority("P4 - Low");
    else setPriority("");
  }, [impact, urgency, dbMatrix]);

  const selectedCategoryObj = categories?.find((c) => c.id === selectedCategoryId);

  // Calculate field visibility & required status based on DB config + active rules
  const getFieldConfig = (fieldName: string) => {
    const dbField = dbFields?.find((f) => f.field_name === fieldName);
    let visible = dbField ? dbField.is_visible : true;
    let required = dbField ? dbField.is_required : false;
    let readOnly = dbField ? dbField.is_read_only : false;

    // Apply conditional rules dynamically
    if (dbRules && dbRules.length > 0) {
      // Check if there are ANY reported_for rules for this field
      const profileRules = dbRules.filter((r) => r.is_active && r.trigger_field === "reported_for" && r.target_field === fieldName);
      if (profileRules.length > 0) {
        const activeProfileRule = profileRules.find((r) => r.trigger_value === reportedForType);
        visible = activeProfileRule ? activeProfileRule.action === "show" : false;
      }

      // Check category rules
      dbRules.forEach((rule) => {
        if (!rule.is_active || rule.target_field !== fieldName) return;
        if (rule.trigger_field === "category" && selectedCategoryObj?.name === rule.trigger_value) {
          if (rule.action === "show") visible = true;
          if (rule.action === "hide") visible = false;
          if (rule.action === "require") required = true;
        }
      });
    }

    return { visible, required, readOnly, dbField };
  };

  const STANDARD_FIELD_NAMES = new Set([
    "reported_for",
    "requester_name",
    "customer_name",
    "customer_email",
    "organization",
    "department",
    "email",
    "requester_email",
    "title",
    "description",
    "category",
    "impact",
    "urgency",
    "priority",
    "attachment",
  ]);

  interface ProfileVisibleField {
    name: string;
    label: string;
    type: string;
    options?: string[];
    placeholder?: string;
    isRequired: boolean;
    width?: string;
    isCustom?: boolean;
  }

  // Helper to check profile-specific field visibility configured in Admin Console
  const isFieldVisibleForProfile = (profileKey: string, fieldName: string, defaultVisible: boolean = true) => {
    // Strictly exclude organization for customer
    if (profileKey === "customer" && (fieldName === "organization" || fieldName === "customer_organization")) {
      return false;
    }
    if (dbRules && dbRules.length > 0) {
      const matchingRule = dbRules.find(
        (r) =>
          r.is_active &&
          r.trigger_field === "reported_for" &&
          r.trigger_value === profileKey &&
          (r.target_field === fieldName ||
           (fieldName === "requester_email" && (r.target_field === "email" || r.target_field === "requester_email")) ||
           (fieldName === "email" && (r.target_field === "email" || r.target_field === "requester_email")) ||
           (fieldName === "customer_email" && (r.target_field === "email" || r.target_field === "customer_email")))
      );
      if (matchingRule) {
        return matchingRule.action === "show";
      }
    }

    return defaultVisible;
  };

  // Dynamically resolve fields configured in Admin Console for the active profile
  const getFieldsForProfile = (profileKey: string): ProfileVisibleField[] => {
    if (profileKey === "myself") return [];

    const baseFieldsMap: Record<string, { name: string; label: string; defaultRequired: boolean }[]> = {
      another_employee: [
        { name: "requester_name", label: "Requester Name", defaultRequired: true },
        { name: "department", label: "Department", defaultRequired: false },
        { name: "requester_email", label: "Email", defaultRequired: true },
      ],
      customer: [
        { name: "customer_name", label: "Customer Name", defaultRequired: true },
        { name: "customer_email", label: "Customer Email", defaultRequired: true },
      ],
    };

    const isBuiltIn = profileKey === "another_employee" || profileKey === "customer";
    const baseList = baseFieldsMap[profileKey] || [];
    const baseNames = new Set(baseList.map((b) => b.name));

    const candidateFields: { name: string; label: string; defaultRequired: boolean; isCustom?: boolean }[] = [
      ...baseList,
    ];

    if (dbRules && dbRules.length > 0) {
      dbRules
        .filter((r) => r.is_active && r.trigger_field === "reported_for" && r.trigger_value === profileKey)
        .forEach((r) => {
          if (profileKey === "customer" && (r.target_field === "organization" || r.target_field === "customer_organization")) {
            return;
          }
          if (!baseNames.has(r.target_field) && !candidateFields.some((c) => c.name === r.target_field)) {
            const matchField = dbFields?.find((f) => f.field_name === r.target_field);
            candidateFields.push({
              name: r.target_field,
              label: matchField?.field_label || r.target_field.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
              defaultRequired: matchField?.is_required || false,
              isCustom: true,
            });
          }
        });
    }

    return candidateFields
      .filter((f) => {
        if (profileKey === "customer" && (f.name === "organization" || f.name === "customer_organization")) {
          return false;
        }
        return isFieldVisibleForProfile(profileKey, f.name, isBuiltIn);
      })
      .map((f) => {
        const matchField = dbFields?.find((f) => f.field_name === f.name);
        return {
          name: f.name,
          label: matchField?.field_label || f.label,
          type: matchField?.field_type || (f.name.includes("email") ? "email" : "text"),
          options: matchField?.options,
          placeholder: matchField?.placeholder,
          isRequired: matchField?.is_required !== undefined ? matchField.is_required : f.defaultRequired,
          width: matchField?.width || "half",
          isCustom: f.isCustom,
        };
      });
  };

  const filteredEmployees = users?.filter((u) => {
    if (!employeeSearch.trim()) return true;
    const q = employeeSearch.toLowerCase();
    const nameMatch = (u.full_name || "").toLowerCase().includes(q);
    const emailMatch = u.email.toLowerCase().includes(q);
    const idMatch = (u.employee_id || u.id || "").toLowerCase().includes(q);
    return nameMatch || emailMatch || idMatch;
  });

  const handleSelectEmployee = (emp: UserAdmin) => {
    setSelectedEmployee(emp);
    setEmployeeSearch("");
    setIsSearchFocused(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    // Validate email format if provided / required
    const emailForValidation = (reportedForType === "another_employee" && !selectedEmployee && isFieldVisibleForProfile("another_employee", "requester_email", true))
      ? onBehalfEmail.trim()
      : (reportedForType === "customer" && isFieldVisibleForProfile("customer", "customer_email", true))
      ? customerEmail.trim()
      : (reportedForType !== "myself" && isFieldVisibleForProfile(reportedForType, "email", false))
      ? onBehalfEmail.trim()
      : "";

    if (emailForValidation) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(emailForValidation)) {
        if (reportedForType === "customer") {
          setErrors((prev) => ({ ...prev, customerEmail: "Please enter a valid email address (e.g. customer@domain.com)" }));
          customerEmailRef.current?.focus();
        } else {
          setErrors((prev) => ({ ...prev, onBehalfEmail: "Please enter a valid email address (e.g. name@company.com)" }));
          onBehalfEmailRef.current?.focus();
        }
        return;
      }
    }

    if (reportedForType === "another_employee" && !selectedEmployee) {
      const isNameVisible = isFieldVisibleForProfile("another_employee", "requester_name", true);
      const isEmailVisible = isFieldVisibleForProfile("another_employee", "requester_email", true);

      if (isNameVisible && !onBehalfName.trim()) {
        setErrors((prev) => ({ ...prev, onBehalfName: "Requester name is required" }));
        onBehalfNameRef.current?.focus();
        return;
      }
      if (isEmailVisible && !onBehalfEmail.trim()) {
        setErrors((prev) => ({ ...prev, onBehalfEmail: "Requester email is required" }));
        onBehalfEmailRef.current?.focus();
        return;
      }
    }

    if (reportedForType === "customer") {
      const isCustNameVisible = isFieldVisibleForProfile("customer", "customer_name", true);
      const isCustEmailVisible = isFieldVisibleForProfile("customer", "customer_email", true);

      if (isCustNameVisible && !customerName.trim()) {
        setErrors((prev) => ({ ...prev, customerName: "Customer name is required" }));
        customerNameRef.current?.focus();
        return;
      }
      if (isCustEmailVisible && !customerEmail.trim()) {
        setErrors((prev) => ({ ...prev, customerEmail: "Customer email is required" }));
        customerEmailRef.current?.focus();
        return;
      }
    }

    // Validate any custom fields configured as required on active profile
    if (reportedForType !== "myself") {
      const activeFields = getFieldsForProfile(reportedForType);
      for (const f of activeFields) {
        if (f.isCustom && f.isRequired) {
          const val = customValues[f.name];
          if (!val || (typeof val === "string" && !val.trim())) {
            alert(`${f.label} is required.`);
            return;
          }
        }
      }
    }

    if (categoryCfg.required && (!selectedCategoryId || !selectedCategoryObj?.name)) {
      setErrors((prev) => ({ ...prev, category: "Please select a Category." }));
      return;
    }

    if (titleCfg.required && !title.trim()) {
      setErrors((prev) => ({ ...prev, title: "Title / summary is required." }));
      titleRef.current?.focus();
      return;
    }

    if (descCfg.required && !description.trim()) {
      setErrors((prev) => ({ ...prev, description: "Description is required." }));
      descRef.current?.focus();
      return;
    }

    if (impactCfg.visible && impactCfg.required && !impact) {
      setErrors((prev) => ({ ...prev, impact: "Please select Impact." }));
      impactRef.current?.focus();
      return;
    }

    if (urgencyCfg.visible && urgencyCfg.required && !urgency) {
      setErrors((prev) => ({ ...prev, urgency: "Please select Urgency." }));
      urgencyRef.current?.focus();
      return;
    }

    const isMspUser = !currentUser?.customer_id;

    let resolvedCustomerName: string | undefined = undefined;
    let resolvedCustomerId: string | null = null;

    if (reportedForType === "customer") {
      resolvedCustomerName = customerName.trim() || undefined;
      resolvedCustomerId = (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerId !== "msp_internal")
        ? selectedCustomerId
        : null;
    } else {
      const targetCust = customers?.find((c) => 
        selectedCustomerId && c.id === selectedCustomerId
      );
      resolvedCustomerName = selectedCustomerId === "msp_internal" || (isMspUser && (!selectedCustomerId || selectedCustomerId === "all"))
        ? (currentUser?.msp_name ? `${currentUser.msp_name} (Internal)` : "MSP Internal")
        : (targetCust?.name || currentUser?.customer_name || undefined);
      resolvedCustomerId = selectedCustomerId === "msp_internal" || (isMspUser && (!selectedCustomerId || selectedCustomerId === "all"))
        ? null
        : (targetCust?.id || (selectedCustomerId && selectedCustomerId !== "all" ? selectedCustomerId : currentUser?.customer_id));
    }

    const payload: any = {
      title,
      description,
      impact,
      urgency,
      priority,
      category: selectedCategoryObj.name,
      reported_for_type: reportedForType,
      created_by_user_id: currentUser?.id,
      requested_for_user_id: currentUser?.id,
      customer_id: resolvedCustomerId && resolvedCustomerId !== "msp_internal" && resolvedCustomerId !== "all" ? resolvedCustomerId : null,
      customer_name: resolvedCustomerName,
    };

    if (reportedForType === "another_employee") {
      if (selectedEmployee) {
        payload.requester_id = selectedEmployee.id;
        payload.requested_for_user_id = selectedEmployee.id;
        payload.department = selectedEmployee.department || onBehalfDepartment || undefined;
        payload.on_behalf_of_name = selectedEmployee.full_name || selectedEmployee.email;
        payload.on_behalf_of_email = selectedEmployee.email;
        if (selectedEmployee.customer_id) payload.customer_id = selectedEmployee.customer_id;
        if (selectedEmployee.customer_name) payload.customer_name = selectedEmployee.customer_name;
      } else {
        if (onBehalfName) payload.on_behalf_of_name = onBehalfName;
        if (onBehalfEmail) payload.on_behalf_of_email = onBehalfEmail;
        if (onBehalfPhone) payload.on_behalf_of_phone = onBehalfPhone;
        if (onBehalfDepartment) payload.department = onBehalfDepartment;
      }
    } else if (reportedForType === "customer") {
      payload.requested_for_user_id = undefined;
      payload.requester_id = undefined;
      payload.on_behalf_of_name = customerName;
      payload.customer_name = customerName;
      payload.on_behalf_of_email = customerEmail;
    } else if (reportedForType !== "myself") {
      // Dynamically added profile option
      payload.requested_for_user_id = undefined;
      payload.requester_id = undefined;
      payload.on_behalf_of_name = onBehalfName || undefined;
      payload.on_behalf_of_email = onBehalfEmail || undefined;
      payload.department = onBehalfDepartment || undefined;
    }

    // Explicitly pass custom_fields object
    payload.custom_fields = { ...customValues };

    // Merge dynamic custom/additional field values into payload top-level
    Object.entries(customValues).forEach(([key, val]) => {
      if (val !== "" && val !== undefined && val !== null) {
        payload[key] = val;
      }
    });

    // Extract phone alias if on_behalf_of_phone is not set yet
    if (!payload.on_behalf_of_phone) {
      const phoneAlias = customValues["phono"] || customValues["phone"] || customValues["phone_number"] || customValues["mobile"] || customValues["contact_number"] || customValues["contact"];
      if (phoneAlias) {
        payload.on_behalf_of_phone = String(phoneAlias);
      }
    }

    if (selectedGroupId) {
      payload.assignment_group_id = selectedGroupId;
    }

    createIncident.mutate(payload, {
      onSuccess: (newTicket) => {
        if (selectedFile && newTicket?.id) {
          uploadAttachment.mutate({ ticketId: newTicket.id, file: selectedFile });
        }
        resetAndClose();
      },
      onError: (err: any) => {
        console.error("Create incident error:", err);
        const msg = err?.response?.data?.detail || "Failed to submit incident. Please verify required fields.";
        alert(msg);
      },
    });
  };

  const resetAndClose = () => {
    onClose();
    setTitle("");
    setDescription("");
    setErrors({});
    setOnBehalfEmailError("");
    setReportedForType("myself");
    setSelectedEmployee(null);
    setOnBehalfName("");
    setOnBehalfEmail("");
    setOnBehalfPhone("");
    setOnBehalfDepartment("");
    setCustomerName("");
    setCustomerEmail("");
    setCustomerOrg("");
    setSelectedFile(null);
    setSelectedGroupId("");
    setImpact("");
    setUrgency("");
    setPriority("");
    setSelectedCategoryId("");
    setCustomValues({});
  };

  // Field Config Helpers
  const titleCfg = getFieldConfig("title");
  const descCfg = getFieldConfig("description");
  const categoryCfg = getFieldConfig("category");
  const impactCfg = getFieldConfig("impact");
  const urgencyCfg = getFieldConfig("urgency");
  const priorityCfg = getFieldConfig("priority");
  const attachmentCfg = getFieldConfig("attachment");
  const reportedForCfg = getFieldConfig("reported_for");

  const customerNameCfg = getFieldConfig("customer_name");
  const customerEmailCfg = getFieldConfig("customer_email");
  const organizationCfg = getFieldConfig("organization");
  const requesterNameCfg = getFieldConfig("requester_name");

  const rawReportedOpts = dbReportedForOpts
    ? dbReportedForOpts.filter((o) => o.is_active)
    : [
        { id: "1", option_key: "myself", option_label: "Myself", is_active: true, display_order: 1 },
        { id: "2", option_key: "another_employee", option_label: "Another Employee", is_active: true, display_order: 2 },
        { id: "3", option_key: "customer", option_label: "Customer", is_active: true, display_order: 3 },
      ];

  // Deduplicate by option_key so only active options are ever selectable
  const activeReportedForOptions = Array.from(
    new Map(rawReportedOpts.filter((opt) => opt.is_active).map((opt) => [opt.option_key, opt])).values()
  );

  // Auto-switch to first available active option if the current selected option was disabled
  useEffect(() => {
    if (activeReportedForOptions.length > 0) {
      const isCurrentOptionActive = activeReportedForOptions.some((o) => o.option_key === reportedForType);
      if (!isCurrentOptionActive) {
        setReportedForType(activeReportedForOptions[0].option_key);
      }
    }
  }, [activeReportedForOptions, reportedForType]);

  return (
    <Transition.Root show={isOpen} as={Fragment}>
      <Dialog as="div" className="relative z-50" onClose={resetAndClose}>
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity" />
        </Transition.Child>

        <div className="fixed inset-0 z-10 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4 text-center sm:p-6">
            <Transition.Child
              as={Fragment}
              enter="ease-out duration-300"
              enterFrom="opacity-0 scale-95 translate-y-4 sm:translate-y-0"
              enterTo="opacity-100 scale-100 translate-y-0"
              leave="ease-in duration-200"
              leaveFrom="opacity-100 scale-100 translate-y-0"
              leaveTo="opacity-0 scale-95 translate-y-4 sm:translate-y-0"
            >
              <Dialog.Panel className="relative transform overflow-hidden rounded-lg bg-white text-left shadow-2xl transition-all sm:my-4 w-full sm:max-w-2xl max-w-[calc(100vw-2rem)] border border-slate-200 max-h-[94vh] flex flex-col">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 bg-white shrink-0">
                  <div className="min-w-0 flex-1 mr-2">
                    <Dialog.Title className="text-sm font-bold text-slate-900">
                      Create Incident
                    </Dialog.Title>
                    <p className="text-xs text-slate-500 font-medium mt-0.5 truncate">
                      Submit new IT service desk incident with dynamic categorization
                    </p>
                  </div>
                  <button
                    type="button"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
                    onClick={resetAndClose}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <form onSubmit={handleSubmit} noValidate className="p-4 sm:p-5 space-y-3 text-xs overflow-y-auto">
                  {/* Top Row: Reported For & Category */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Reported For */}
                    {reportedForCfg.visible && (
                      <div>
                        <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                          {reportedForCfg.dbField?.field_label || "Reported For"} {reportedForCfg.required && <span className="text-red-500">*</span>}
                        </label>
                        <select
                          value={reportedForType}
                          disabled={reportedForCfg.readOnly}
                          onChange={(e) => {
                            setReportedForType(e.target.value);
                            setSelectedEmployee(null);
                            setOnBehalfName("");
                            setOnBehalfEmail("");
                            setOnBehalfPhone("");
                            setCustomerName("");
                            setCustomerEmail("");
                            setCustomerOrg("");
                            setErrors({});
                          }}
                          className="block w-full h-8.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 shadow-2xs focus:border-[#1B45A8] focus:ring-2 focus:ring-[#1B45A8]/15 outline-none cursor-pointer"
                        >
                          {activeReportedForOptions
                            .filter((opt) => {
                              if (opt.option_key === "customer" && (tierInfo.isEndUser || (currentUser?.role || "").toLowerCase().includes("user"))) {
                                return false;
                              }
                              return true;
                            })
                            .map((opt) => (
                              <option key={opt.id || opt.option_key} value={opt.option_key}>
                                {opt.option_key === "myself"
                                  ? `${opt.option_label || "Myself"} (${currentUser?.full_name || currentUser?.email || "user"})`
                                  : (opt.option_label || opt.option_key)}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}

                    {/* Category */}
                    {categoryCfg.visible && (
                      <div>
                        <label htmlFor="category" className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                          {categoryCfg.dbField?.field_label || "Category"} {categoryCfg.required && <span className="text-red-500">*</span>}
                        </label>
                        <CategoryCombobox
                          id="category"
                          disabled={categoryCfg.readOnly}
                          required={categoryCfg.required}
                          value={selectedCategoryId}
                          error={Boolean(errors.category)}
                          onChange={(catId) => {
                            setSelectedCategoryId(catId);
                            if (catId) {
                              setErrors((prev) => {
                                const next = { ...prev };
                                delete next.category;
                                return next;
                              });
                            }
                          }}
                          categories={categories || []}
                          placeholder="Search category..."
                        />
                        {errors.category && (
                          <p className="mt-1 text-[11px] font-semibold text-red-600 flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" />
                            {errors.category}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Dynamic Profile Fields (Configured dynamically in Admin Console) */}
                  {reportedForType !== "myself" && (() => {
                    const profileFields = getFieldsForProfile(reportedForType);
                    if (profileFields.length === 0) return null;

                    return (
                      <div className="bg-slate-50/60 rounded-lg p-3 border border-slate-200/80 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {profileFields.map((f) => {
                            const isRequesterName = f.name === "requester_name";
                            const isCustomerName = f.name === "customer_name";
                            const isGenericName = !isRequesterName && !isCustomerName && (f.name === "name" || f.name === "full_name");

                            const isRequesterEmail = f.name === "requester_email";
                            const isCustomerEmail = f.name === "customer_email";
                            const isGenericEmail = !isRequesterEmail && !isCustomerEmail && f.name === "email";

                            const isDept = f.name === "department";
                            const isPhone = f.name === "phone" || f.name === "phone_number" || f.name === "mobile" || f.name === "contact_number";

                            const isColSpan2 =
                              f.width === "full" ||
                              f.type === "textarea" ||
                              (profileFields.length % 2 === 1 && f === profileFields[profileFields.length - 1]);

                            if (isRequesterName) {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <input
                                    ref={onBehalfNameRef}
                                    type="text"
                                    value={onBehalfName}
                                    onChange={(e) => {
                                      setOnBehalfName(e.target.value);
                                      if (e.target.value.trim()) {
                                        setErrors((prev) => {
                                          const next = { ...prev };
                                          delete next.onBehalfName;
                                          return next;
                                        });
                                      }
                                    }}
                                    placeholder={f.placeholder || "Full Name"}
                                    className={`w-full h-8.5 rounded-lg border bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8] ${
                                      errors.onBehalfName ? "border-red-500 bg-red-50" : "border-slate-300"
                                    }`}
                                  />
                                  {errors.onBehalfName && (
                                    <p className="mt-1 text-[10px] font-bold text-red-600 flex items-center gap-1">
                                      <AlertCircle className="h-3 w-3" /> {errors.onBehalfName}
                                    </p>
                                  )}
                                </div>
                              );
                            }

                            if (isCustomerName) {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <input
                                    ref={customerNameRef}
                                    type="text"
                                    value={customerName}
                                    onChange={(e) => {
                                      setCustomerName(e.target.value);
                                      if (e.target.value.trim()) {
                                        setErrors((prev) => {
                                          const next = { ...prev };
                                          delete next.customerName;
                                          return next;
                                        });
                                      }
                                    }}
                                    placeholder={f.placeholder || "Customer Name"}
                                    className={`w-full h-8.5 rounded-lg border bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8] ${
                                      errors.customerName ? "border-red-500 bg-red-50" : "border-slate-300"
                                    }`}
                                  />
                                  {errors.customerName && (
                                    <p className="mt-1 text-[10px] font-bold text-red-600 flex items-center gap-1">
                                      <AlertCircle className="h-3 w-3" /> {errors.customerName}
                                    </p>
                                  )}
                                </div>
                              );
                            }

                            if (isRequesterEmail) {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <input
                                    ref={onBehalfEmailRef}
                                    type="email"
                                    value={onBehalfEmail}
                                    onChange={(e) => {
                                      setOnBehalfEmail(e.target.value);
                                      setOnBehalfEmailError("");
                                      if (e.target.value.trim()) {
                                        setErrors((prev) => {
                                          const next = { ...prev };
                                          delete next.onBehalfEmail;
                                          return next;
                                        });
                                      }
                                    }}
                                    placeholder={f.placeholder || "name@company.com"}
                                    className={`w-full h-8.5 rounded-lg border bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8] ${
                                      errors.onBehalfEmail || onBehalfEmailError ? "border-red-500 bg-red-50" : "border-slate-300"
                                    }`}
                                  />
                                  {(errors.onBehalfEmail || onBehalfEmailError) && (
                                    <p className="mt-1 text-[10px] font-bold text-red-600 flex items-center gap-1">
                                      <AlertCircle className="h-3 w-3" /> {errors.onBehalfEmail || onBehalfEmailError}
                                    </p>
                                  )}
                                </div>
                              );
                            }

                            if (isCustomerEmail) {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <input
                                    ref={customerEmailRef}
                                    type="email"
                                    value={customerEmail}
                                    onChange={(e) => {
                                      setCustomerEmail(e.target.value);
                                      if (e.target.value.trim()) {
                                        setErrors((prev) => {
                                          const next = { ...prev };
                                          delete next.customerEmail;
                                          return next;
                                        });
                                      }
                                    }}
                                    placeholder={f.placeholder || "customer@domain.com"}
                                    className={`w-full h-8.5 rounded-lg border bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8] ${
                                      errors.customerEmail ? "border-red-500 bg-red-50" : "border-slate-300"
                                    }`}
                                  />
                                  {errors.customerEmail && (
                                    <p className="mt-1 text-[10px] font-bold text-red-600 flex items-center gap-1">
                                      <AlertCircle className="h-3 w-3" /> {errors.customerEmail}
                                    </p>
                                  )}
                                </div>
                              );
                            }

                            if (isDept) {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <input
                                    type="text"
                                    value={onBehalfDepartment}
                                    onChange={(e) => setOnBehalfDepartment(e.target.value)}
                                    placeholder={f.placeholder || "e.g. Finance, Engineering, Operations"}
                                    className="w-full h-8.5 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8]"
                                  />
                                </div>
                              );
                            }

                            if (isGenericName) {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <input
                                    type="text"
                                    value={onBehalfName}
                                    onChange={(e) => setOnBehalfName(e.target.value)}
                                    placeholder={f.placeholder || `Enter ${f.label}`}
                                    className="w-full h-8.5 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8]"
                                  />
                                </div>
                              );
                            }

                            if (isGenericEmail) {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <input
                                    type="email"
                                    value={onBehalfEmail}
                                    onChange={(e) => {
                                      setOnBehalfEmail(e.target.value);
                                      setOnBehalfEmailError("");
                                    }}
                                    placeholder={f.placeholder || "name@domain.com"}
                                    className={`w-full h-8.5 rounded-lg border bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8] ${
                                      onBehalfEmailError ? "border-red-400" : "border-slate-300"
                                    }`}
                                  />
                                  {onBehalfEmailError && (
                                    <p className="mt-1 text-[10px] font-bold text-red-600 flex items-center gap-1">
                                      <AlertCircle className="h-3 w-3" /> {onBehalfEmailError}
                                    </p>
                                  )}
                                </div>
                              );
                            }

                            if (isPhone) {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <input
                                    type="text"
                                    value={onBehalfPhone || customValues[f.name] || ""}
                                    onChange={(e) => {
                                      setOnBehalfPhone(e.target.value);
                                      setCustomValues((prev) => ({ ...prev, [f.name]: e.target.value }));
                                    }}
                                    placeholder={f.placeholder || "e.g. +1 555-0199"}
                                    className="w-full h-8.5 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8]"
                                  />
                                </div>
                              );
                            }

                            if (f.type === "select") {
                              return (
                                <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <select
                                    required={f.isRequired}
                                    value={customValues[f.name] || ""}
                                    onChange={(e) => setCustomValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                                    className="w-full h-8.5 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 cursor-pointer shadow-2xs outline-none focus:border-[#1B45A8]"
                                  >
                                    <option value="">Select {f.label}...</option>
                                    {f.options?.map((opt: string) => (
                                      <option key={opt} value={opt}>{opt}</option>
                                    ))}
                                  </select>
                                </div>
                              );
                            }

                            if (f.type === "textarea") {
                              return (
                                <div key={f.name} className="sm:col-span-2">
                                  <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                    {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                  </label>
                                  <textarea
                                    rows={2}
                                    required={f.isRequired}
                                    value={customValues[f.name] || ""}
                                    onChange={(e) => setCustomValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                                    placeholder={f.placeholder || `Enter ${f.label}...`}
                                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8] resize-none"
                                  />
                                </div>
                              );
                            }

                            return (
                              <div key={f.name} className={isColSpan2 ? "sm:col-span-2" : ""}>
                                <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                                  {f.label} {f.isRequired && <span className="text-red-500">*</span>}
                                </label>
                                <input
                                  type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "email" ? "email" : "text"}
                                  required={f.isRequired}
                                  value={customValues[f.name] || ""}
                                  onChange={(e) => setCustomValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                                  placeholder={f.placeholder || `Enter ${f.label}...`}
                                  className="w-full h-8.5 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 shadow-2xs outline-none focus:border-[#1B45A8]"
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Title / Summary */}
                  {titleCfg.visible && (
                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label htmlFor="title" className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                          {titleCfg.dbField?.field_label || "Title"} {titleCfg.required && <span className="text-red-500">*</span>}
                        </label>
                        <span className="text-[11px] font-semibold text-slate-400">
                          {title.length}/100
                        </span>
                      </div>
                      <input
                        ref={titleRef}
                        type="text"
                        name="title"
                        id="title"
                        maxLength={100}
                        readOnly={titleCfg.readOnly}
                        placeholder={titleCfg.dbField?.placeholder || "Short summary of the issue (max 100 chars)"}
                        value={title}
                        onChange={(e) => {
                          setTitle(e.target.value.slice(0, 100));
                          if (e.target.value.trim()) {
                            setErrors((prev) => {
                              const next = { ...prev };
                              delete next.title;
                              return next;
                            });
                          }
                        }}
                        className={`block w-full h-8.5 rounded-lg border px-3 text-xs text-slate-800 shadow-2xs outline-none break-words ${
                          errors.title
                            ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                            : "border-slate-300 focus:border-[#1B45A8] focus:ring-2 focus:ring-[#1B45A8]/15"
                        }`}
                      />
                      {errors.title && (
                        <p className="mt-1 text-[11px] font-semibold text-red-600 flex items-center gap-1">
                          <AlertCircle className="h-3 w-3" />
                          {errors.title}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Description / Describe your issue */}
                  {descCfg.visible && (
                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label htmlFor="description" className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                          {descCfg.dbField?.field_label || "Description"} {descCfg.required && <span className="text-red-500">*</span>}
                        </label>
                        <span className={`text-[11px] font-semibold ${description.length >= 1000 ? "text-red-500 font-bold" : description.length >= 900 ? "text-amber-500" : "text-slate-400"}`}>
                          {description.length}/1000
                        </span>
                      </div>
                      <textarea
                        ref={descRef}
                        id="description"
                        name="description"
                        rows={8}
                        maxLength={1000}
                        readOnly={descCfg.readOnly}
                        placeholder={descCfg.dbField?.placeholder || "Describe the issue in detail (max 1,000 characters)"}
                        value={description}
                        onChange={(e) => {
                          setDescription(e.target.value.slice(0, 1000));
                          if (e.target.value.trim()) {
                            setErrors((prev) => {
                              const next = { ...prev };
                              delete next.description;
                              return next;
                            });
                          }
                        }}
                        className={`block w-full rounded-lg border px-3 py-2 text-xs text-slate-800 shadow-2xs outline-none max-h-[300px] overflow-y-auto break-words ${
                          errors.description
                            ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                            : "border-slate-300 focus:border-[#1B45A8] focus:ring-2 focus:ring-[#1B45A8]/15"
                        }`}
                      />
                      {errors.description && (
                        <p className="mt-1 text-[11px] font-semibold text-red-600 flex items-center gap-1">
                          <AlertCircle className="h-3 w-3" />
                          {errors.description}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Impact, Urgency, Priority Card Group */}
                  {(impactCfg.visible || urgencyCfg.visible || priorityCfg.visible) && (
                    <div className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {/* Impact */}
                      {impactCfg.visible && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                            {impactCfg.dbField?.field_label || "Impact"} {impactCfg.required && <span className="text-red-500">*</span>}
                          </label>
                          <select
                            ref={impactRef}
                            value={impact}
                            disabled={impactCfg.readOnly}
                            onChange={(e) => {
                              setImpact(e.target.value);
                              if (e.target.value) {
                                setErrors((prev) => {
                                  const next = { ...prev };
                                  delete next.impact;
                                  return next;
                                });
                              }
                            }}
                            className={`w-full h-8 rounded-lg border px-2.5 text-xs font-semibold text-slate-800 shadow-2xs outline-none cursor-pointer ${
                              errors.impact
                                ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                                : "border-slate-300 bg-white focus:border-[#1B45A8]"
                            }`}
                          >
                            <option value="">-- Select Impact --</option>
                            <option value="Low">Low (Individual User)</option>
                            <option value="Medium">Medium (Group/Multiple)</option>
                            <option value="High">High (Department/Org)</option>
                          </select>
                          {errors.impact && (
                            <p className="mt-1 text-[11px] font-semibold text-red-600 flex items-center gap-1">
                              <AlertCircle className="h-3 w-3" />
                              {errors.impact}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Urgency */}
                      {urgencyCfg.visible && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                            {urgencyCfg.dbField?.field_label || "Urgency"} {urgencyCfg.required && <span className="text-red-500">*</span>}
                          </label>
                          <select
                            ref={urgencyRef}
                            value={urgency}
                            disabled={urgencyCfg.readOnly}
                            onChange={(e) => {
                              setUrgency(e.target.value);
                              if (e.target.value) {
                                setErrors((prev) => {
                                  const next = { ...prev };
                                  delete next.urgency;
                                  return next;
                                });
                              }
                            }}
                            className={`w-full h-8 rounded-lg border px-2.5 text-xs font-semibold text-slate-800 shadow-2xs outline-none cursor-pointer ${
                              errors.urgency
                                ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                                : "border-slate-300 bg-white focus:border-[#1B45A8]"
                            }`}
                          >
                            <option value="">-- Select Urgency --</option>
                            <option value="Low">Low (Minor Inconvenience)</option>
                            <option value="Medium">Medium (Workaround Available)</option>
                            <option value="High">High (Blocked / Outage)</option>
                          </select>
                          {errors.urgency && (
                            <p className="mt-1 text-[11px] font-semibold text-red-600 flex items-center gap-1">
                              <AlertCircle className="h-3 w-3" />
                              {errors.urgency}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Priority */}
                      {priorityCfg.visible && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#64748B] uppercase tracking-wider mb-1">
                            {priorityCfg.dbField?.field_label || "Priority"}
                          </label>
                          <div className={`h-8 w-full rounded-lg border border-slate-300 px-3 flex items-center text-xs font-bold shadow-2xs ${
                            priority ? "bg-slate-100/80 text-slate-800" : "bg-slate-50 text-slate-400 font-normal italic"
                          }`}>
                            {priority || "Calculated from Impact & Urgency"}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Attachment & Actions Footer (Single Inline Bar) */}
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                    {/* Attachment */}
                    {attachmentCfg.visible ? (
                      <div>
                        {!selectedFile ? (
                          <label className="inline-flex items-center gap-1.5 h-8.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 text-xs font-semibold text-slate-700 shadow-2xs transition cursor-pointer">
                            <input
                              type="file"
                              disabled={attachmentCfg.readOnly}
                              className="hidden"
                              onChange={(e) => {
                                if (e.target.files && e.target.files[0]) {
                                  const file = e.target.files[0];
                                  if (file.size > 2 * 1024 * 1024) {
                                    alert(`"${file.name}" exceeds the maximum allowed file size of 2 MB.`);
                                    e.target.value = "";
                                    return;
                                  }
                                  setSelectedFile(file);
                                }
                              }}
                            />
                            <Paperclip className="h-3.5 w-3.5 text-[#1B45A8]" />
                            <span>Attach File</span>
                            <span className="text-[10px] text-slate-400 font-medium">(Max 2MB)</span>
                          </label>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 h-8.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 shadow-2xs">
                            <Paperclip className="h-3.5 w-3.5 text-[#1B45A8]" />
                            <span className="max-w-[160px] truncate">{selectedFile.name}</span>
                            <span className="text-[10px] text-slate-400">({(selectedFile.size / 1024).toFixed(1)} KB)</span>
                            <button
                              type="button"
                              onClick={() => setSelectedFile(null)}
                              className="text-xs font-bold text-rose-600 hover:text-rose-800 ml-1 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    ) : <div />}

                    {/* Action Buttons */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="h-8.5 rounded-lg border border-[#D3DCE6] bg-white px-4 text-xs font-bold text-slate-700 shadow-2xs hover:bg-[#1B45A8] hover:text-white hover:border-[#1B45A8] active:bg-[#1B45A8] active:text-white transition cursor-pointer"
                        onClick={resetAndClose}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={
                          createIncident.isPending ||
                          (reportedForType === "another_employee" && !selectedEmployee && isFieldVisibleForProfile("another_employee", "requester_name", true) && !onBehalfName.trim()) ||
                          (reportedForType === "customer" && isFieldVisibleForProfile("customer", "customer_name", true) && !customerName.trim())
                        }
                        className="h-8.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-5 text-xs font-bold text-white shadow-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 transition cursor-pointer"
                      >
                        {createIncident.isPending ? "Submitting..." : "Submit Incident"}
                      </button>
                    </div>
                  </div>
                </form>
              </Dialog.Panel>
            </Transition.Child>
          </div>
        </div>
      </Dialog>
    </Transition.Root>
  );
}
