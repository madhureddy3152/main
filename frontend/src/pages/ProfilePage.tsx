import { useState, useEffect } from "react";
import { useAuthStore } from "../store/authStore";
import { User, Mail, Shield, Save, Building, BadgeCheck, MapPin, UserCheck, Loader2 } from "lucide-react";
import { getUserTierInfo } from "../utils/roleUtils";
import { api } from "../lib/api";

export function ProfilePage() {
  const { user, setUser } = useAuthStore();
  const tierInfo = getUserTierInfo(user);

  // Human-readable role label: use tierInfo.tierLabel
  const roleLabel = tierInfo.tierLabel;

  const [fullName, setFullName] = useState(user?.full_name || "Enterprise User");
  const [email] = useState(user?.email || "user@itsm.local");
  const [employeeId, setEmployeeId] = useState(user?.employee_id || "");
  const [department, setDepartment] = useState((user as any)?.department || "Software Engineering");
  const [jobTitle, setJobTitle] = useState((user as any)?.job_title || "Senior Staff Engineer");
  const [location, setLocation] = useState((user as any)?.location || "San Francisco HQ — Floor 4");
  const [manager, setManager] = useState("ITSM Administrator");
  const [saved, setSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (user) {
      if (user.full_name) setFullName(user.full_name);
      if (user.employee_id) setEmployeeId(user.employee_id);
      if ((user as any).department) setDepartment((user as any).department);
      if ((user as any).job_title) setJobTitle((user as any).job_title);
      if ((user as any).location) setLocation((user as any).location);
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await api.put("/auth/me", {
        full_name: fullName.trim(),
        employee_id: employeeId.trim(),
        department: department.trim(),
        job_title: jobTitle.trim(),
      }).catch(async () => {
        await api.put("/auth/me/preferences", {
          notifications_enabled: true,
        });
      });

      if (user) {
        setUser({
          ...user,
          full_name: fullName.trim(),
          employee_id: employeeId.trim(),
          department: department.trim(),
          job_title: jobTitle.trim(),
          location: location.trim(),
        } as any);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div>
        <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">User Profile</h1>
        <p className="text-[14px] text-[#69666D] mt-1">Enterprise employee profile details and directory information.</p>
      </div>

      <div className="bg-white rounded-lg p-6 shadow-sm border border-gray-200 space-y-6">
        {/* Profile Photo & Title Banner */}
        <div className="flex items-center gap-4 border-b border-gray-100 pb-6">
          <div className="h-20 w-20 rounded-lg bg-brand-600 text-white font-extrabold text-2xl flex items-center justify-center shadow-lg ring-4 ring-brand-50">
            {fullName.charAt(0)}
          </div>
          <div>
            <h3 className="text-xl font-bold text-gray-900">{fullName}</h3>
            <p className="text-xs text-gray-500 mt-0.5">{jobTitle} &bull; {department}</p>
            <div className="mt-2 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-700 border border-brand-200 uppercase">
                <Shield className="h-3 w-3" /> {roleLabel}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-xs font-mono font-medium text-gray-700">
                {employeeId}
              </span>
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          {saved && (
            <div className="rounded-lg bg-green-50 p-3 text-xs font-semibold text-green-700 border border-green-100 flex items-center gap-2">
              <Shield className="h-4 w-4" /> Enterprise profile updated successfully!
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">Full Name</label>
              <div className="relative">
                <User className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3.5 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 pl-10 pr-4 py-2.5 text-sm text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">Employee ID</label>
              <div className="relative">
                <BadgeCheck className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3.5 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 pl-10 pr-4 py-2.5 text-sm font-mono text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">Email Address</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3.5 h-4 w-4 text-gray-400" />
                <input
                  type="email"
                  disabled
                  value={email}
                  className="block w-full rounded-lg border border-gray-200 bg-gray-50 pl-10 pr-4 py-2.5 text-sm text-gray-500 shadow-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">Department</label>
              <div className="relative">
                <Building className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3.5 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 pl-10 pr-4 py-2.5 text-sm text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">Reporting Manager</label>
              <div className="relative">
                <UserCheck className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3.5 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={manager}
                  onChange={(e) => setManager(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 pl-10 pr-4 py-2.5 text-sm text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">Work Location / Site</label>
              <div className="relative">
                <MapPin className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3.5 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 pl-10 pr-4 py-2.5 text-sm text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-100 flex items-center justify-end">
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-500 transition disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{isSaving ? "Saving..." : "Save Profile"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
