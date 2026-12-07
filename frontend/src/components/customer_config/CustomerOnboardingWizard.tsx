import { useState, useEffect, useRef } from "react";
import {
  Building2, Layers, GitMerge, Check, ChevronRight, ChevronLeft, X,
  AlertCircle, CheckCircle2, Loader2, Globe, ShieldCheck
} from "lucide-react";
import { api } from "../../lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { useAssignmentGroups } from "../../hooks/useAssignmentGroups";
import { useAvailableSLATiers } from "../../hooks/useSLA";
import { useAuthStore } from "../../store/authStore";

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

type ValidationState = "idle" | "checking" | "available" | "taken" | "invalid";

interface FieldValidation {
  state: ValidationState;
  message: string;
}

const IDLE: FieldValidation = { state: "idle", message: "" };

export function CustomerOnboardingWizard({ isOpen, onClose }: Props) {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const { data: groups = [] } = useAssignmentGroups();
  const { slaTiers: availableSlaTiers } = useAvailableSLATiers();
  const [currentStep, setCurrentStep] = useState(1);

  // ── Step 1: Basic Details ──────────────────────────────────
  const [name, setName] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [code, setCode] = useState("");
  const [domain, setDomain] = useState("");
  const [email, setEmail] = useState("");
  const [contractTier, setContractTier] = useState("Premium Support");

  // ── Step 2: Support & SLA ──────────────────────────────────
  const [supportTeamAvailable, setSupportTeamAvailable] = useState<boolean>(true);
  const [primaryGroupId, setPrimaryGroupId] = useState("");
  const [backupGroupId, setBackupGroupId] = useState("");
  const [escalationGroupId, setEscalationGroupId] = useState("");
  const [assignmentStrategy, setAssignmentStrategy] = useState("Round Robin");
  const [csmName, setCsmName] = useState("");
  const [slaContract, setSlaContract] = useState("");
  const [businessHours, setBusinessHours] = useState("24x7 Enterprise Continuous Coverage");

  const totalSteps = 2;
  const stepTitles = ["Organization Details", "Support & SLA Allocation"];

  const [domainValidation, setDomainValidation] = useState<FieldValidation>(IDLE);
  const [codeValidation, setCodeValidation] = useState<FieldValidation>(IDLE);
  const [emailValidation, setEmailValidation] = useState<FieldValidation>(IDLE);
  const [codeFormatError, setCodeFormatError] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [customerNameTouched, setCustomerNameTouched] = useState(false);
  const [codeTouched, setCodeTouched] = useState(false);
  const [domainTouched, setDomainTouched] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const domainRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const domainTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const codeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emailTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Domain format & length validator (RFC DNS + max 100 chars) ────
  const getDomainValidationError = (d: string): string | null => {
    const trimmed = d.trim().toLowerCase();
    if (!trimmed) return "Primary Domain is mandatory.";
    if (trimmed.length > 100) {
      return "Primary Domain must not exceed 100 characters.";
    }
    const labels = trimmed.split(".");
    if (labels.length < 2) {
      return "Invalid domain format. Example: company.com";
    }
    if (labels.some((lbl) => !lbl || lbl.length > 63)) {
      return "Each domain label must be between 1 and 63 characters (RFC DNS limit).";
    }
    const tld = labels[labels.length - 1];
    if (!/^[a-z]{2,24}$/.test(tld)) {
      return "Invalid domain extension. TLD must be 2 to 24 letters (e.g. company.com).";
    }
    const labelRegex = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
    if (labels.slice(0, -1).some((lbl) => !labelRegex.test(lbl))) {
      return "Invalid domain format. Example: company.com";
    }
    return null;
  };

  const isValidDomainFormat = (d: string): boolean => {
    return getDomainValidationError(d) === null;
  };

  // ── Debounced domain check ─────────────────────────────────
  useEffect(() => {
    if (domainTimer.current) clearTimeout(domainTimer.current);
    const trimmed = domain.trim().toLowerCase();

    if (!trimmed) {
      setDomainValidation(IDLE);
      return;
    }
    const domainErr = getDomainValidationError(trimmed);
    if (domainErr) {
      setDomainValidation({ state: "invalid", message: domainErr });
      return;
    }

    setDomainValidation({ state: "checking", message: `Checking availability of '${trimmed}'...` });
    domainTimer.current = setTimeout(async () => {
      try {
        const { data } = await api.get(`/customers/validate?domain=${encodeURIComponent(trimmed)}`);
        if (data.available) {
          setDomainValidation({ state: "available", message: data.message });
        } else {
          setDomainValidation({ state: "taken", message: data.message });
        }
      } catch {
        setDomainValidation({ state: "idle", message: "" });
      }
    }, 600);
  }, [domain]);

  // ── Debounced code check ───────────────────────────────────
  useEffect(() => {
    if (codeTimer.current) clearTimeout(codeTimer.current);
    const trimmed = code.trim().toUpperCase();

    if (!trimmed) {
      setCodeValidation(IDLE);
      return;
    }

    if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) {
      setCodeValidation({
        state: "invalid",
        message: "Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed."
      });
      return;
    }

    if (!/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9_-]+$/.test(trimmed)) {
      setCodeValidation({
        state: "invalid",
        message: "Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01)."
      });
      return;
    }

    setCodeValidation({ state: "checking", message: `Checking availability of '${trimmed}'...` });
    codeTimer.current = setTimeout(async () => {
      try {
        const { data } = await api.get(`/customers/validate?code=${encodeURIComponent(trimmed)}`);
        if (data.available) {
          setCodeValidation({ state: "available", message: data.message });
        } else {
          setCodeValidation({ state: "taken", message: data.message });
        }
      } catch {
        setCodeValidation({ state: "idle", message: "" });
      }
    }, 600);
  }, [code]);

  // ── Debounced email check ──────────────────────────────────
  useEffect(() => {
    if (emailTimer.current) clearTimeout(emailTimer.current);
    const trimmed = email.trim().toLowerCase();

    if (!trimmed) {
      setEmailValidation(IDLE);
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmed)) {
      setEmailValidation({ state: "invalid", message: "Invalid email format. Example: admin@company.com" });
      return;
    }

    setEmailValidation({ state: "checking", message: `Checking availability of '${trimmed}'...` });
    emailTimer.current = setTimeout(async () => {
      try {
        const { data } = await api.get(`/customers/validate?email=${encodeURIComponent(trimmed)}`);
        if (data.available) {
          setEmailValidation({ state: "available", message: data.message });
        } else {
          setEmailValidation({ state: "taken", message: data.message });
        }
      } catch {
        setEmailValidation({ state: "idle", message: "" });
      }
    }, 600);
  }, [email]);

  // Reset on close
  useEffect(() => {
    if (!isOpen) {
      setCurrentStep(1);
      setName(""); setCustomerName(""); setCode(""); setDomain(""); setEmail("");
      setContractTier("Premium Support");
      setDomainValidation(IDLE); setCodeValidation(IDLE); setEmailValidation(IDLE);
      setShowConfirm(false);
      setEmailTouched(false);
      setNameTouched(false);
      setCustomerNameTouched(false);
      setCodeTouched(false);
      setDomainTouched(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  // ── Email validation (Mandatory) ───────────────────────────
  const emailError = (() => {
    const trimmed = email.trim();
    if (!trimmed) {
      return "Customer Admin Email is mandatory.";
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmed)) {
      return "Invalid email format. Example: admin@company.com";
    }
    return "";
  })();

  // ── Step 1 can proceed? ────────────────────────────────────
  const effectiveName = name.trim() || customerName.trim();
  const effectiveCustName = customerName.trim() || name.trim();
  const isCodeValidFormat = !!code.trim() && /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9_-]+$/.test(code.trim());
  const isDomainValidFormat = !!domain.trim() && isValidDomainFormat(domain);

  const step1Valid =
    !!effectiveName &&
    !!effectiveCustName &&
    isCodeValidFormat &&
    !codeFormatError &&
    isDomainValidFormat &&
    !!email.trim() &&
    !emailError &&
    codeValidation.state !== "taken" &&
    codeValidation.state !== "invalid" &&
    domainValidation.state !== "taken" &&
    domainValidation.state !== "invalid" &&
    emailValidation.state !== "taken" &&
    emailValidation.state !== "invalid";

  const handleNextStep1 = () => {
    setNameTouched(true);
    setCustomerNameTouched(true);
    setCodeTouched(true);
    setDomainTouched(true);
    setEmailTouched(true);

    if (!name.trim()) {
      nameRef.current?.focus();
      return;
    }
    if (!code.trim() || codeFormatError || codeValidation.state === "taken" || codeValidation.state === "invalid") {
      codeRef.current?.focus();
      return;
    }
    if (!domain.trim() || !isValidDomainFormat(domain) || domainValidation.state === "taken" || domainValidation.state === "invalid") {
      domainRef.current?.focus();
      return;
    }
    if (!email.trim() || emailError || emailValidation.state === "taken" || emailValidation.state === "invalid") {
      emailRef.current?.focus();
      return;
    }
    setCurrentStep(2);
  };

  const step2Valid = !!primaryGroupId && primaryGroupId.trim() !== "" && !!slaContract && slaContract.trim() !== "";
  const canFinish = !isSubmitting && step1Valid && step2Valid;

  // ── Validation badge UI ────────────────────────────────────
  const ValidationBadge = ({ v, label }: { v: FieldValidation; label: string }) => {
    if (v.state === "idle") return null;
    if (v.state === "checking") return (
      <p className="mt-1.5 flex items-start gap-1.5 min-w-0 text-[11px] font-semibold text-blue-600">
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 mt-0.5" />
        <span className="min-w-0 break-all [overflow-wrap:anywhere]">{v.message}</span>
      </p>
    );
    if (v.state === "available") return (
      <p className="mt-1.5 flex items-start gap-1.5 min-w-0 text-[11px] font-bold text-emerald-600">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span className="min-w-0 break-all [overflow-wrap:anywhere]">✓ {label} Available — {v.message}</span>
      </p>
    );
    if (v.state === "taken") return (
      <div className="mt-2 p-2.5 rounded-lg bg-red-50 border border-red-200 min-w-0">
        <p className="flex items-start gap-1.5 min-w-0 text-[11px] font-bold text-red-700">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span className="min-w-0 break-all [overflow-wrap:anywhere]">✕ {label} Already Registered — {v.message}</span>
        </p>
      </div>
    );
    if (v.state === "invalid") return (
      <p className="mt-1.5 flex items-start gap-1.5 min-w-0 text-[11px] font-bold text-rose-600">
        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span className="min-w-0 break-all [overflow-wrap:anywhere]">{v.message}</span>
      </p>
    );
    return null;
  };

  // ── Handle finish ──────────────────────────────────────────
  const handleFinish = async () => {
    setIsSubmitting(true);
    setShowConfirm(false);
    try {
      const { data: created } = await api.post("/customers", {
        name,
        customer_name: customerName.trim() || undefined,
        code: code.trim().toUpperCase(),
        domain: domain.trim() || undefined,
        contact_email: email.trim() || undefined,
        primary_group_id: primaryGroupId && primaryGroupId.trim() !== "" ? primaryGroupId : undefined,
        backup_group_id: backupGroupId && backupGroupId.trim() !== "" ? backupGroupId : undefined,
        escalation_group_id: escalationGroupId && escalationGroupId.trim() !== "" ? escalationGroupId : undefined,
        assignment_strategy: assignmentStrategy,
        csm_name: csmName || undefined,
        sla_contract: slaContract,
        business_hours: businessHours,
        contract_tier: slaContract || contractTier,
        support_team_available: supportTeamAvailable,
      });

      await queryClient.invalidateQueries({ queryKey: ["customers"], refetchType: "all" });
      await queryClient.invalidateQueries({ queryKey: ["contracts"], refetchType: "all" });
      await queryClient.invalidateQueries({ queryKey: ["routing-rules"], refetchType: "all" });
      await queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      await queryClient.invalidateQueries({ queryKey: ["admin-users"], refetchType: "all" });
      await queryClient.invalidateQueries({ queryKey: ["managers-list"], refetchType: "all" });
      await queryClient.invalidateQueries({ queryKey: ["platform-analytics"], refetchType: "all" });

      await queryClient.refetchQueries({ queryKey: ["customers"] });
      await queryClient.refetchQueries({ queryKey: ["contracts"] });
      onClose();
    } catch (err: any) {
      const detail = err?.response?.data?.detail || "Failed to provision customer organization";
      alert(detail);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-lg max-w-3xl w-full max-h-[90vh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">

        {/* ── HEADER & PROGRESS ───────────────────────────────── */}
        <div className="p-6 pb-4 border-b border-slate-100 shrink-0 space-y-4 bg-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-lg bg-brand-600 text-white shadow-md">
                <Building2 className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-[15px] font-extrabold text-slate-900">Customer Onboarding Wizard</h2>
                <p className="text-[13px] text-slate-500">Streamlined 2-step MSP customer setup and resource allocation.</p>
              </div>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-slate-600 cursor-pointer p-1.5 rounded-lg hover:bg-slate-100 transition">
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[13px] font-extrabold text-slate-700">
              <span>Step {currentStep} of {totalSteps}: {stepTitles[currentStep - 1]}</span>
              <span className="text-brand-600 font-mono">{Math.round((currentStep / totalSteps) * 100)}% Complete</span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-brand-600 transition-all duration-300 rounded-full"
                style={{ width: `${(currentStep / totalSteps) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {/* ── SCROLLABLE STEP BODY ────────────────────────────── */}
        <div className="flex-1 overflow-y-auto p-6 text-xs font-semibold text-slate-700 space-y-4">

          {/* ── STEP 1: BASIC DETAILS ───────────────────────── */}
          {currentStep === 1 && (
            <div className="space-y-4">
              <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                <Building2 className="h-4 w-4 text-brand-600" /> Step 1: Customer Organization Details
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                {/* Customer Name */}
                <div className="min-w-0">
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="block text-[13px] font-bold text-gray-700">
                      Customer Name <span className="text-red-500">*</span>
                    </label>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {customerName.length}/100
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={customerName}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 100);
                      setCustomerName(val);
                      if (!customerNameTouched) setCustomerNameTouched(true);
                      if (!nameTouched || !name) setName(val);
                    }}
                    onBlur={() => setCustomerNameTouched(true)}
                    placeholder="e.g. John Smith"
                    className={`w-full p-2.5 rounded-lg border font-bold text-slate-900 text-[13px] transition-colors break-words ${
                      customerNameTouched && !customerName.trim()
                        ? "border-red-400 bg-red-50 focus:ring-red-200"
                        : "border-slate-300 focus:border-brand-500"
                    }`}
                  />
                  {customerNameTouched && !customerName.trim() && (
                    <p className="mt-1.5 flex items-center gap-1 text-[13px] font-bold text-red-600 animate-fade-in">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Customer Name is mandatory.
                    </p>
                  )}
                </div>

                {/* Customer Organization Name */}
                <div className="min-w-0">
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="block text-[13px] font-bold text-gray-700">
                      Customer Organization Name <span className="text-red-500">*</span>
                    </label>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {name.length}/100
                    </span>
                  </div>
                  <input
                    ref={nameRef}
                    type="text"
                    required
                    maxLength={100}
                    value={name}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 100);
                      setName(val);
                      if (!nameTouched) setNameTouched(true);
                      if (!customerNameTouched || !customerName) setCustomerName(val);
                    }}
                    onBlur={() => setNameTouched(true)}
                    placeholder="e.g. Enterprise Client Org"
                    className={`w-full p-2.5 rounded-lg border font-bold text-slate-900 text-[13px] transition-colors break-words ${
                      nameTouched && !name.trim()
                        ? "border-red-500 bg-red-50 focus:ring-red-200"
                        : "border-slate-300 focus:border-brand-500"
                    }`}
                  />
                  {nameTouched && !name.trim() && (
                    <p className="mt-1.5 flex items-center gap-1 text-[13px] font-bold text-red-600 animate-fade-in">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Customer Organization Name is mandatory.
                    </p>
                  )}
                </div>

                {/* Customer ID / Code */}
                <div className="min-w-0">
                  <label className="block text-[13px] font-bold text-gray-700 mb-1.5">
                    Customer ID (Unique Identifier) <span className="text-red-500">*</span>
                  </label>
                  <input
                    ref={codeRef}
                    type="text"
                    required
                    maxLength={50}
                    value={code}
                    onChange={(e) => {
                      const raw = e.target.value.slice(0, 50);
                      setCode(raw.toUpperCase());
                      if (!codeTouched) setCodeTouched(true);
                      if (raw && !/^[a-zA-Z0-9_-]+$/.test(raw)) {
                        setCodeFormatError("Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed.");
                      } else if (raw && !/^(?=.*[a-zA-Z])(?=.*\d)[a-zA-Z0-9_-]+$/.test(raw)) {
                        setCodeFormatError("Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).");
                      } else {
                        setCodeFormatError("");
                      }
                    }}
                    onBlur={() => setCodeTouched(true)}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData("text").slice(0, 50);
                      if (/[^a-zA-Z0-9_-]/.test(pasted)) {
                        setCodeFormatError("Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed.");
                      } else if (!/^(?=.*[a-zA-Z])(?=.*\d)[a-zA-Z0-9_-]+$/.test(pasted)) {
                        setCodeFormatError("Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).");
                      } else {
                        setCodeFormatError("");
                      }
                    }}
                    placeholder="e.g. CUST01"
                    className={`w-full p-2.5 rounded-lg border font-bold text-slate-900 text-[13px] uppercase transition-colors break-words ${
                      (codeTouched && !code.trim()) || codeFormatError || codeValidation.state === "taken" || codeValidation.state === "invalid"
                        ? "border-red-500 bg-red-50 focus:ring-red-200"
                        : codeValidation.state === "available" && !codeFormatError
                        ? "border-emerald-400 bg-emerald-50"
                        : "border-slate-300"
                    }`}
                  />
                  {codeTouched && !code.trim() ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-bold text-red-600">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Customer ID is mandatory.
                    </p>
                  ) : codeFormatError ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-bold text-red-600">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      {codeFormatError}
                    </p>
                  ) : (
                    <ValidationBadge v={codeValidation} label="Customer ID" />
                  )}
                </div>

                {/* Primary Domain */}
                <div className="min-w-0">
                  <label className="block text-[13px] font-bold text-gray-700 mb-1.5 flex items-center gap-1">
                    <Globe className="h-3.5 w-3.5 text-brand-600" />
                    Primary Domain <span className="text-red-500">*</span>
                  </label>
                  <input
                    ref={domainRef}
                    type="text"
                    required
                    maxLength={100}
                    value={domain}
                    onChange={(e) => {
                      setDomain(e.target.value.slice(0, 100));
                      if (!domainTouched) setDomainTouched(true);
                    }}
                    onBlur={() => setDomainTouched(true)}
                    placeholder="e.g. company.com"
                    className={`w-full p-2.5 rounded-lg border font-mono text-[13px] transition-colors break-words ${
                      (domainTouched && !domain.trim()) || domainValidation.state === "taken" || domainValidation.state === "invalid"
                        ? "border-red-500 bg-red-50"
                        : domainValidation.state === "available"
                        ? "border-emerald-400 bg-emerald-50"
                        : "border-slate-300"
                    }`}
                  />
                  {domainTouched && !domain.trim() ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-bold text-red-600">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Primary Domain is mandatory.
                    </p>
                  ) : (
                    <ValidationBadge v={domainValidation} label="Domain" />
                  )}
                </div>

                {/* Customer Admin Email */}
                <div className="min-w-0">
                  <label className="block text-[13px] font-bold text-gray-700 mb-1.5">
                    Customer Admin Email <span className="text-red-500">*</span>
                  </label>
                  <input
                    ref={emailRef}
                    type="email"
                    required
                    maxLength={100}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value.slice(0, 100));
                      if (!emailTouched) setEmailTouched(true);
                    }}
                    onBlur={() => setEmailTouched(true)}
                    placeholder={domain.trim() ? `admin@${domain.trim()}` : "admin@company.com"}
                    className={`w-full p-2.5 rounded-lg border text-[13px] font-semibold transition-colors break-words ${
                      (emailTouched && (!email.trim() || emailError)) || emailValidation.state === "taken" || emailValidation.state === "invalid"
                        ? "border-red-500 bg-red-50 focus:ring-red-200"
                        : emailValidation.state === "available"
                        ? "border-emerald-400 bg-emerald-50"
                        : "border-slate-300 focus:border-brand-500"
                    }`}
                  />
                  {(emailTouched || email.trim().length > 0) && emailError ? (
                    <p className="mt-1.5 flex items-start gap-1 text-[13px] font-bold text-red-600 animate-fade-in">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span className="min-w-0 break-all [overflow-wrap:anywhere]">{emailError}</span>
                    </p>
                  ) : (
                    <ValidationBadge v={emailValidation} label="Admin Email" />
                  )}
                </div>

              </div>


              {/* Domain Blocked Warning Banner */}
              {domainValidation.state === "taken" && (
                <div className="p-4 bg-red-50 border border-red-300 rounded-lg flex items-start gap-3 min-w-0">
                  <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-red-800">⛔ Customer Onboarding Blocked</p>
                    <p className="text-[11px] text-red-700 mt-0.5 leading-relaxed break-all [overflow-wrap:anywhere]">
                      {domainValidation.message} Please use a different primary domain or review the existing customer record.
                    </p>
                  </div>
                </div>
              )}

              {/* Code Blocked Warning Banner */}
              {codeValidation.state === "taken" && (
                <div className="p-4 bg-red-50 border border-red-300 rounded-lg flex items-start gap-3 min-w-0">
                  <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-red-800">⛔ Customer ID Already Exists</p>
                    <p className="text-[11px] text-red-700 mt-0.5 break-all [overflow-wrap:anywhere]">
                      {codeValidation.message}
                    </p>
                  </div>
                </div>
              )}

              {/* Email Blocked Warning Banner */}
              {emailValidation.state === "taken" && (
                <div className="p-4 bg-red-50 border border-red-300 rounded-lg flex items-start gap-3">
                  <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-extrabold text-red-800">⛔ Admin Email Already Registered</p>
                    <p className="text-[11px] text-red-700 mt-0.5 leading-relaxed">
                      {emailValidation.message}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── STEP 2: SUPPORT & SLA ───────────────────────── */}
          {currentStep === 2 && (
            <div className="space-y-4">
              <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#1B45A8]" /> Step 2: Support & SLA Configuration
              </h3>

              {/* Support Configuration */}
              <div className="p-4 bg-white rounded-lg border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-extrabold text-slate-900 text-[15px]">Support Configuration</h4>
                    <p className="text-[13px] text-slate-500">Does this customer have their own internal IT support team?</p>
                  </div>
                  <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setSupportTeamAvailable(true)}
                      className={`px-3 py-1 rounded-lg text-[13px] font-extrabold transition cursor-pointer ${
                        supportTeamAvailable ? "bg-emerald-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      ○ Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setSupportTeamAvailable(false)}
                      className={`px-3 py-1 rounded-lg text-[13px] font-extrabold transition cursor-pointer ${
                        !supportTeamAvailable ? "bg-red-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      ○ No
                    </button>
                  </div>
                </div>
                <p className="text-[13px] text-slate-500 font-medium bg-slate-50 p-2.5 rounded-lg border border-slate-200/80">
                  💡 {supportTeamAvailable
                    ? "If enabled, incidents are routed to the customer's internal support team first."
                    : "If disabled, incidents are routed directly to the selected MSP support group."}
                </p>

                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-[13px] font-bold text-gray-700 mb-1.5">Select Primary Assignment Group *</label>
                    <select
                      value={primaryGroupId}
                      onChange={(e) => setPrimaryGroupId(e.target.value)}
                      className={`w-full p-2.5 rounded-lg border font-bold text-[13px] bg-white text-slate-900 ${
                        !primaryGroupId ? "border-rose-400 focus:ring-rose-500" : "border-slate-300"
                      }`}
                    >
                      <option value="">-- Select Primary Assignment Group --</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.owner_type === "CUSTOMER" ? "Customer Group" : "MSP Group"})
                        </option>
                      ))}
                    </select>
                    {!primaryGroupId && (
                      <p className="mt-1 text-[13px] font-bold text-rose-600 flex items-center gap-1">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        Please select a Primary Assignment Group from the dropdown to continue.
                      </p>
                    )}
                  </div>
                  <div className="p-3 bg-[#EEF6FD] rounded-lg border border-[#CFE3F6] flex items-center gap-2.5">
                    <GitMerge className="h-4 w-4 text-[#1B45A8] shrink-0" />
                    <div>
                      <p className="text-[13px] font-extrabold text-slate-900">Automatic Assignment Routing Rule</p>
                      <p className="text-[13px] text-slate-600 font-medium">
                        An active Assignment Routing Rule targeting the selected support group will be automatically generated upon account provisioning.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* SLA Selection */}
              <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[13px] font-bold text-gray-700 mb-1.5">
                      Select SLA Support Tier <span className="text-red-500 font-bold">*</span>
                    </label>
                    <span className="text-[13px] font-semibold text-slate-500">
                      {availableSlaTiers.length > 0 ? `${availableSlaTiers.length} SLA Tier(s) Available` : "0 SLA Tiers Defined"}
                    </span>
                  </div>
                  <select
                    required
                    value={slaContract}
                    onChange={(e) => {
                      const selectedVal = e.target.value;
                      setSlaContract(selectedVal);
                      setContractTier(selectedVal);
                    }}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px] bg-white text-slate-900 cursor-pointer"
                  >
                    <option value="" disabled>
                      {availableSlaTiers.length === 0
                        ? "-- No SLA Tiers Created Yet --"
                        : "-- Select SLA Support Tier * --"}
                    </option>
                    {availableSlaTiers.map((opt) => (
                      <option key={opt.id} value={opt.name}>
                        {opt.label || opt.name}
                      </option>
                    ))}
                  </select>
                  {slaContract ? (
                    <p className="mt-1.5 text-[13px] text-slate-500 font-medium">
                      Incidents submitted for this customer will automatically enforce the selected SLA targets.
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[13px] font-bold text-rose-600 flex items-center gap-1">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Please select an SLA Support Tier to continue.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

        </div>

        {/* ── CONFIRMATION DIALOG (inline) ─────────────────── */}
        {showConfirm && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg space-y-3">
            <p className="text-xs font-extrabold text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Confirm Customer Creation
            </p>
            <div className="text-[11px] text-emerald-800 space-y-1">
              <p><strong>Name:</strong> {name}</p>
              <p><strong>Customer ID:</strong> {code.toUpperCase()}</p>
              <p><strong>Domain:</strong> {domain || "—"}</p>
              <p><strong>Admin Email:</strong> {email || "—"}</p>
              <p><strong>SLA:</strong> {slaContract || contractTier || "—"}</p>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => setShowConfirm(false)}
                className="px-4 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleFinish}
                disabled={isSubmitting}
                className="px-5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black hover:bg-emerald-500 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {isSubmitting ? "Provisioning..." : "Confirm & Create Customer"}
              </button>
            </div>
          </div>
        )}

        {/* ── FOOTER NAVIGATION ───────────────────────────── */}
        <div className="flex items-center justify-between p-4 px-6 border-t border-slate-100 bg-slate-50/80 shrink-0">
          <button
            type="button"
            disabled={currentStep === 1}
            onClick={() => setCurrentStep((prev) => Math.max(prev - 1, 1))}
            className="px-4 py-2 rounded-lg border border-slate-300 font-bold text-xs hover:bg-white disabled:opacity-30 cursor-pointer flex items-center gap-1 transition"
          >
            <ChevronLeft className="h-4 w-4" /> Back
          </button>

          {currentStep === 1 ? (
            <button
              type="button"
              onClick={handleNextStep1}
              className="px-5 py-2 rounded-lg bg-brand-600 text-white font-extrabold text-xs hover:bg-brand-500 cursor-pointer shadow-xs flex items-center gap-1 transition"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!canFinish || showConfirm}
              onClick={() => setShowConfirm(true)}
              className="px-6 py-2 rounded-lg bg-emerald-600 text-white font-black text-xs hover:bg-emerald-500 cursor-pointer shadow-md flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition"
              title={!step2Valid ? "Please select both an Assigned Support Group and an SLA Tier." : ""}
            >
              <Check className="h-4 w-4" /> Finish & Provision Account
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
