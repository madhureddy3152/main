import React, { useState, useEffect } from "react";
import { X, Layers, UserCheck, ShieldCheck, Clock, Users, Sliders, AlertCircle, Info, Lock } from "lucide-react";
import type { CustomerDTO } from "../../hooks/useCustomers";
import type { AssignmentGroup } from "../../hooks/useAssignmentGroups";
import type { UserAdmin } from "../../hooks/useUsers";
import { useAvailableSLATiers } from "../../hooks/useSLA";

interface Props {
  customer: CustomerDTO | null;
  groups: AssignmentGroup[];
  users: UserAdmin[];
  isOpen: boolean;
  onClose: () => void;
  onSave: (updated: Partial<CustomerDTO>) => Promise<void>;
  initialTab?: "all" | "groups" | "csm" | "sla" | "engineers";
}

export function SupportConfigModal({ customer, groups = [], users = [], isOpen, onClose, onSave, initialTab = "all" }: Props) {
  const { slaTiers: availableSlaTiers } = useAvailableSLATiers();
  const [supportTeamAvailable, setSupportTeamAvailable] = useState<boolean>(true);
  const [primaryGroupId, setPrimaryGroupId] = useState<string>("");
  const [backupGroupId, setBackupGroupId] = useState<string>("");
  const [escalationGroupId, setEscalationGroupId] = useState<string>("");
  const [assignmentStrategy, setAssignmentStrategy] = useState<string>("Round Robin");
  const [csmId, setCsmId] = useState<string>("");
  const [businessHours, setBusinessHours] = useState<string>("24x7 Coverage");
  const [slaContract, setSlaContract] = useState<string>("");
  const [contractTier, setContractTier] = useState<string>("Premium Support");
  const [dedicatedEngineerIds, setDedicatedEngineerIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"all" | "groups" | "csm" | "sla" | "engineers">(initialTab);

  useEffect(() => {
    if (customer) {
      setSupportTeamAvailable(customer.support_team_available !== false);
      setPrimaryGroupId(customer.primary_group_id || groups[0]?.id || "");
      setBackupGroupId(customer.backup_group_id || groups[1]?.id || "");
      setEscalationGroupId(customer.escalation_group_id || groups[2]?.id || "");
      setAssignmentStrategy(customer.assignment_strategy || "Round Robin");
      setCsmId(customer.csm_id || "");
      setBusinessHours(customer.business_hours || "24x7 Coverage");
      setSlaContract(customer.sla_contract || "");
      setContractTier(customer.contract_tier || "Premium Support");
      setDedicatedEngineerIds(customer.dedicated_engineer_ids || []);
      setActiveTab(initialTab);
    }
  }, [customer, initialTab, groups]);

  if (!isOpen || !customer) return null;

  // Filter MSP Managers for CSM selection
  const mspManagers = users.filter(
    (u) => u.role === "manager" || u.role === "msp_manager" || u.role === "admin" || u.role === "msp_admin"
  );

  // Filter MSP Engineers for Dedicated Support Engineers selection
  const mspEngineers = users.filter(
    (u) => u.role.includes("agent") || u.role.includes("engineer") || u.role === "user"
  );

  // Dedicated Support Contract check
  const isDedicatedContract = contractTier === "Dedicated Support" || contractTier === "Premium Named Engineer Service";

  const handleContractTierChange = (newTier: string) => {
    setContractTier(newTier);
    if (newTier !== "Dedicated Support" && newTier !== "Premium Named Engineer Service") {
      setDedicatedEngineerIds([]);
    }
  };

  const handleToggleEngineer = (userId: string) => {
    if (!isDedicatedContract) {
      setErrorMsg("Dedicated Support Engineers are only available under Dedicated Support contracts.");
      setTimeout(() => setErrorMsg(null), 4000);
      return;
    }
    if (dedicatedEngineerIds.includes(userId)) {
      setDedicatedEngineerIds(dedicatedEngineerIds.filter((id) => id !== userId));
    } else {
      setDedicatedEngineerIds([...dedicatedEngineerIds, userId]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slaContract || !slaContract.trim()) {
      setErrorMsg("Please select an SLA Contract (Required)");
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await onSave({
        primary_group_id: primaryGroupId || undefined,
        backup_group_id: backupGroupId || undefined,
        escalation_group_id: escalationGroupId || undefined,
        assignment_strategy: assignmentStrategy,
        csm_id: csmId || undefined,
        business_hours: businessHours,
        sla_contract: slaContract,
        contract_tier: contractTier,
        dedicated_engineer_ids: isDedicatedContract ? dedicatedEngineerIds : [],
        support_team_available: supportTeamAvailable,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || "Failed to update support configuration");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg max-w-3xl w-full p-6 space-y-6 shadow-2xl border border-slate-200 my-8">

        {/* HEADER */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-lg bg-[#1B45A8] text-white shadow-md">
              <Layers className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-[15px] font-extrabold text-slate-900">
                Configure Support Architecture for {customer.name}
              </h2>
              <p className="text-[13px] text-slate-500 font-medium mt-0.5">
                Enterprise MSP Resource Assignment: Support Groups, CSM, SLA, and Business Hours.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* ERROR NOTIFICATION */}
        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* TABS */}
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`px-3 py-1.5 rounded-lg font-extrabold text-[13px] transition cursor-pointer ${activeTab === "all" ? "bg-[#1B45A8] text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
          >
            All Support Settings
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("groups")}
            className={`px-3 py-1.5 rounded-lg font-extrabold text-[13px] transition cursor-pointer ${activeTab === "groups" ? "bg-[#1B45A8] text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
          >
            Support Groups
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("sla")}
            className={`px-3 py-1.5 rounded-lg font-extrabold text-[13px] transition cursor-pointer ${activeTab === "sla" ? "bg-emerald-600 text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
          >
            SLA & Hours
          </button>
          {isDedicatedContract && (
            <button
              type="button"
              onClick={() => setActiveTab("engineers")}
              className={`px-3 py-1.5 rounded-lg font-extrabold text-[13px] transition cursor-pointer ${activeTab === "engineers" ? "bg-[#1B45A8] text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Dedicated Engineers
            </button>
          )}
        </div>


        <form onSubmit={handleSubmit} className="space-y-5 text-[13px] font-semibold text-slate-700 max-h-[60vh] overflow-y-auto pr-1">

          {/* SUPPORT CONFIGURATION CARD */}
          <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-slate-900 text-[13px] uppercase tracking-wider text-slate-900">
                  Support Configuration
                </h3>
                <p className="text-[11px] text-slate-500 font-medium">Internal Support Team Available</p>
              </div>
              <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSupportTeamAvailable(true)}
                  className={`px-3 py-1 rounded-lg text-[13px] font-extrabold transition cursor-pointer ${supportTeamAvailable ? "bg-emerald-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                >
                  ○ Yes
                </button>
                <button
                  type="button"
                  onClick={() => setSupportTeamAvailable(false)}
                  className={`px-3 py-1 rounded-lg text-[13px] font-extrabold transition cursor-pointer ${!supportTeamAvailable ? "bg-red-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                >
                  ○ No
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 font-medium bg-slate-50 p-2.5 rounded-lg border border-slate-200/80">
              💡 {supportTeamAvailable
                ? "If enabled, incidents are routed to the customer's internal support team first."
                : "If disabled, all incidents are routed directly to the MSP."}
            </p>
          </div>

          {/* GROUPS & ASSIGNMENT POLICY SECTION */}
          {(activeTab === "all" || activeTab === "groups") && (
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 space-y-4">
              <h3 className="font-extrabold text-slate-900 text-[13px] flex items-center gap-2 uppercase tracking-wider text-[#1B45A8]">
                <Layers className="h-4 w-4 text-[#1B45A8]" /> Support Group Assignment & Policy
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Single Assigned Support Group */}
                <div>
                  <label className="block text-[13px] font-bold text-[#64748B] uppercase tracking-wider mb-1.5">Assigned Support Group *</label>
                  <select
                    value={primaryGroupId}
                    onChange={(e) => setPrimaryGroupId(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px] bg-white text-slate-900"
                  >
                    <option value="">-- Select Assigned Support Group --</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1">Single MSP support group mapped to handle incidents for this customer.</p>
                </div>

                {/* Escalation Group */}
                <div>
                  <label className="block text-[13px] font-bold text-[#64748B] uppercase tracking-wider mb-1.5">Escalation Group</label>
                  <select
                    value={escalationGroupId}
                    onChange={(e) => setEscalationGroupId(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px] bg-white text-slate-900"
                  >
                    <option value="">-- Select Escalation Group --</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1">Escalation target if SLA timers exceed threshold.</p>
                </div>
              </div>

              {/* Assignment Method */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[13px] font-bold text-[#64748B] uppercase tracking-wider mb-1.5">Assignment Method</label>
                  <select
                    value={assignmentStrategy}
                    onChange={(e) => setAssignmentStrategy(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px] bg-white text-slate-900"
                  >
                    <option value="Round Robin">Round Robin (Sequential Distribution)</option>
                    <option value="Least Loaded">Least Loaded (Lowest Active Incidents)</option>
                    <option value="Skill Based">Skill Based (Skill Matching)</option>
                    <option value="Manual Claim">Manual Claim (Queue Claim)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[13px] font-bold text-[#64748B] uppercase tracking-wider mb-1.5">Escalation Time</label>
                  <select
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-[13px] bg-white text-slate-900"
                    defaultValue="30 Minutes"
                  >
                    <option value="15 Minutes">15 Minutes</option>
                    <option value="30 Minutes">30 Minutes</option>
                    <option value="60 Minutes">60 Minutes</option>
                    <option value="120 Minutes">120 Minutes</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* SLA & CONTRACT SECTION */}
          {(activeTab === "all" || activeTab === "sla") && (
            <div className="bg-emerald-50/40 p-4 rounded-lg border border-emerald-100 space-y-4">
              <h3 className="font-extrabold text-emerald-900 text-[13px] flex items-center gap-2 uppercase tracking-wider">
                <ShieldCheck className="h-4 w-4 text-emerald-600" /> SLA Commitments & Governance
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                {/* SLA Contract */}
                <div>
                  <label className="block text-[13px] font-bold text-[#64748B] uppercase tracking-wider mb-1.5">
                    SLA Contract <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    value={slaContract}
                    onChange={(e) => setSlaContract(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-emerald-200 font-bold text-[13px] bg-white text-slate-900 cursor-pointer"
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
                </div>

                {/* Business Hours */}
                <div>
                  <label className="block text-[13px] font-bold text-[#64748B] uppercase tracking-wider mb-1.5">Business Hours Coverage</label>
                  <select
                    value={businessHours}
                    onChange={(e) => setBusinessHours(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-emerald-200 font-bold text-[13px] bg-white text-slate-900"
                  >
                    <option value="24x7 Coverage">24x7 Enterprise Continuous Coverage</option>
                    <option value="8x5 Business Hours (Mon-Fri 9AM-5PM)">8x5 Standard Business Hours (Mon-Fri 9AM-5PM)</option>
                    <option value="12x5 Extended Coverage (Mon-Fri 8AM-8PM)">12x5 Extended Coverage (Mon-Fri 8AM-8PM)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* DEDICATED ENGINEERS SECTION (ONLY FOR DEDICATED OR PREMIUM NAMED CONTRACTS) */}
          {isDedicatedContract && (activeTab === "all" || activeTab === "engineers") && (
            <div className="bg-[#EEF6FD]/50 p-4 rounded-lg border border-[#CFE3F6] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-[#1B45A8] text-[13px] flex items-center gap-2 uppercase tracking-wider">
                  <Users className="h-4 w-4 text-[#1B45A8]" /> Dedicated Support Engineers (Named Resource Allocation)
                </h3>
              </div>

              <div className="max-h-48 overflow-y-auto border border-[#CFE3F6] rounded-lg p-3 space-y-2 bg-white">
                {mspEngineers.map((eng) => {
                  const isChecked = dedicatedEngineerIds.includes(eng.id);
                  return (
                    <label
                      key={eng.id}
                      className={`flex items-center justify-between p-2 rounded-lg border cursor-pointer transition ${isChecked ? "bg-[#EEF6FD] border-[#CFE3F6]" : "bg-slate-50 border-slate-200 hover:bg-slate-100"
                        }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleEngineer(eng.id)}
                          className="rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8]"
                        />
                        <span className="text-[13px] font-bold text-slate-900">👨‍💻 {eng.full_name || eng.email}</span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 bg-slate-200 px-2 py-0.5 rounded">
                        {eng.role}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* ACTIONS */}
          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 font-bold hover:bg-slate-50 cursor-pointer text-[13px] text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-lg bg-[#1B45A8] text-white font-extrabold text-[13px] hover:bg-[#153784] cursor-pointer shadow-xs flex items-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? "Saving Configuration..." : "Save Support Architecture"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
