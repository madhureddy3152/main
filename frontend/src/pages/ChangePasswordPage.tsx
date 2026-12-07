import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../store/authStore";
import { api } from "../lib/api";
import { 
  ShieldCheck, 
  KeyRound, 
  CheckCircle2, 
  XCircle, 
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff
} from "lucide-react";

export function ChangePasswordPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const updateUserMustChangePassword = useAuthStore((s) => s.updateUserMustChangePassword);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  
  const [errorMsg, setErrorMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Strong password policy rules
  const hasMinLength = newPassword.length >= 8;
  const hasUppercase = /[A-Z]/.test(newPassword);
  const hasLowercase = /[a-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSpecial = /[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/.test(newPassword);
  const isMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const isPasswordValid = hasMinLength && hasUppercase && hasLowercase && hasNumber && hasSpecial && isMatch;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (!isPasswordValid) {
      setErrorMsg("Please satisfy all password complexity rules before submitting.");
      return;
    }

    setIsSubmitting(true);
    try {
      await api.post("/auth/change-password", {
        new_password: newPassword,
        confirm_password: confirmPassword,
      });

      updateUserMustChangePassword(false);
      navigate("/dashboard");
    } catch (err: any) {
      setErrorMsg(err.response?.data?.detail || "Failed to update password. Please check complexity rules.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white rounded-lg shadow-xl border border-slate-200 overflow-hidden">
        {/* Security Banner Header */}
        <div className="bg-slate-900 p-6 text-white border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-brand-600/20 text-brand-400 rounded-lg border border-brand-500/30">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-white tracking-tight">
                Mandatory First-Login Password Setup
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Enterprise IT Security Policy &bull; Account: {user?.email}
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <div className="bg-[#EEF6FD] rounded-lg p-4 border border-[#CFE3F6] text-[#1B45A8] text-xs flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-[#1B45A8] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Welcome, {user?.full_name || "Employee"}!</p>
              <p className="mt-1 leading-relaxed text-[#153784] font-medium">
                You authenticated successfully with your temporary system password. Per enterprise security compliance, please configure a new password below.
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
              <XCircle className="h-4 w-4 shrink-0" />
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                New Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-slate-400" />
                <input
                  type={showNewPassword ? "text" : "password"}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-10 py-2.5 text-xs font-medium focus:border-brand-500 focus:ring-brand-500"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition cursor-pointer p-1"
                  title={showNewPassword ? "Hide password" : "Show password"}
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Confirm Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-slate-400" />
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-10 py-2.5 text-xs font-medium focus:border-brand-500 focus:ring-brand-500"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition cursor-pointer p-1"
                  title={showConfirmPassword ? "Hide password" : "Show password"}
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Real-time Password Complexity Rules Checklist */}
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 space-y-2 text-xs">
              <span className="font-extrabold text-slate-900 block mb-1">Strong Password Requirements:</span>
              <div className="grid grid-cols-2 gap-2">
                <div className={`flex items-center gap-1.5 font-medium ${hasMinLength ? "text-emerald-700 font-bold" : "text-slate-500"}`}>
                  {hasMinLength ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <XCircle className="h-3.5 w-3.5 text-slate-400" />}
                  Minimum 8 characters
                </div>
                <div className={`flex items-center gap-1.5 font-medium ${hasUppercase ? "text-emerald-700 font-bold" : "text-slate-500"}`}>
                  {hasUppercase ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <XCircle className="h-3.5 w-3.5 text-slate-400" />}
                  1 Uppercase letter (A-Z)
                </div>
                <div className={`flex items-center gap-1.5 font-medium ${hasLowercase ? "text-emerald-700 font-bold" : "text-slate-500"}`}>
                  {hasLowercase ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <XCircle className="h-3.5 w-3.5 text-slate-400" />}
                  1 Lowercase letter (a-z)
                </div>
                <div className={`flex items-center gap-1.5 font-medium ${hasNumber ? "text-emerald-700 font-bold" : "text-slate-500"}`}>
                  {hasNumber ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <XCircle className="h-3.5 w-3.5 text-slate-400" />}
                  1 Number (0-9)
                </div>
                <div className={`flex items-center gap-1.5 font-medium ${hasSpecial ? "text-emerald-700 font-bold" : "text-slate-500"}`}>
                  {hasSpecial ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <XCircle className="h-3.5 w-3.5 text-slate-400" />}
                  1 Special character
                </div>
                <div className={`flex items-center gap-1.5 font-medium ${isMatch ? "text-emerald-700 font-bold" : "text-slate-500"}`}>
                  {isMatch ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <XCircle className="h-3.5 w-3.5 text-slate-400" />}
                  Passwords match
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={!isPasswordValid || isSubmitting}
              className="w-full rounded-lg bg-brand-600 py-3 text-xs font-bold text-white shadow-md hover:bg-brand-500 disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center justify-center gap-2 mt-4 cursor-pointer"
            >
              {isSubmitting ? "Updating Password..." : "Update Password & Activate Account"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
