import { useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";
import { 
  ShieldCheck, 
  Building2, 
  Mail, 
  Lock, 
  CheckCircle2, 
  AlertOctagon, 
  ArrowRight, 
  RefreshCw,
  Eye,
  EyeOff,
  Check,
  X
} from "lucide-react";

export function ActivateAccountPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const navigate = useNavigate();
  const { setToken, setUser } = useAuthStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accountInfo, setAccountInfo] = useState<{
    email: string;
    full_name: string;
    customer_name: string;
  } | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError("No activation token provided. Please check the link in your welcome email.");
      setLoading(false);
      return;
    }

    const verifyToken = async () => {
      try {
        const { data } = await api.get(`/auth/verify-activation-token?token=${token}`);
        setAccountInfo({
          email: data.email,
          full_name: data.full_name,
          customer_name: data.customer_name,
        });
      } catch (err: any) {
        setError(
          err.response?.data?.detail || 
          "Activation link has expired (24 hours) or is invalid. Please contact your MSP Administrator to request a new activation link."
        );
      } finally {
        setLoading(false);
      }
    };

    verifyToken();
  }, [token]);

  // Password validations
  const hasMinLength = newPassword.length >= 8;
  const hasUppercase = /[A-Z]/.test(newPassword);
  const hasLowercase = /[a-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSpecial = /[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/.test(newPassword);
  const isMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const isPasswordValid = hasMinLength && hasUppercase && hasLowercase && hasNumber && hasSpecial && isMatch;

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSuccessMessage(null);

    if (!isPasswordValid) {
      setSubmitError("Please satisfy all password complexity criteria before activating.");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.post("/auth/activate-account", {
        token,
        new_password: newPassword,
      });

      if (data.access_token) {
        useAuthStore.setState({ token: data.access_token, isAuthenticated: true });
        api.defaults.headers.common["Authorization"] = `Bearer ${data.access_token}`;

        // Fetch current user details safely
        try {
          const meRes = await api.get("/auth/me");
          if (meRes.data) {
            setUser(meRes.data);
          }
        } catch {
          // If /auth/me fails, user is still activated and can log in normally
        }
      }

      setSuccessMessage("Account activated successfully! Redirecting to Customer Dashboard...");

      setTimeout(() => {
        const user = useAuthStore.getState().user;
        const customerSlug = user?.customer_slug;
        if (customerSlug) {
          navigate(`/${customerSlug}/dashboard`);
        } else {
          navigate("/");
        }
      }, 1500);
    } catch (err: any) {
      setSubmitError(err.response?.data?.detail || "Failed to activate account. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col justify-center py-12 sm:px-6 lg:px-8 font-sans">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center space-y-2">
        <div className="inline-flex h-14 w-14 items-center justify-center rounded-lg bg-brand-600 shadow-xl text-white mx-auto">
          <ShieldCheck className="h-8 w-8" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Managed IT Services</h1>
        <p className="text-xs text-brand-300 font-semibold uppercase tracking-widest">Account Activation</p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-lg">
        <div className="bg-slate-800/90 backdrop-blur-md py-8 px-6 shadow-2xl border border-slate-700 sm:rounded-lg sm:px-10">
          {loading ? (
            <div className="py-12 text-center space-y-4">
              <RefreshCw className="h-8 w-8 text-brand-400 animate-spin mx-auto" />
              <p className="text-sm font-semibold text-slate-300">Verifying secure activation token...</p>
            </div>
          ) : error ? (
            <div className="text-center space-y-6 py-4">
              <div className="h-16 w-16 bg-red-500/10 border border-red-500/20 text-red-400 rounded-full flex items-center justify-center mx-auto">
                <AlertOctagon className="h-8 w-8" />
              </div>
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-white">Activation Link Expired or Invalid</h3>
                <p className="text-xs text-slate-400 leading-relaxed max-w-sm mx-auto">
                  {error}
                </p>
              </div>
              <div className="pt-2">
                <button
                  onClick={() => navigate("/login")}
                  className="w-full inline-flex justify-center items-center gap-2 rounded-lg bg-slate-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-600 transition"
                >
                  Return to Login Page
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Organization Info Box */}
              <div className="bg-slate-900/80 rounded-lg p-4 border border-slate-700/70 space-y-2 text-xs">
                <div className="flex items-center gap-2 text-brand-400 font-extrabold uppercase tracking-wider text-[11px]">
                  <Building2 className="h-4 w-4" /> {accountInfo?.customer_name}
                </div>
                <div className="text-slate-300 font-semibold flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-slate-500" /> Username: <span className="font-mono text-white">{accountInfo?.email}</span>
                </div>
                <div className="text-emerald-400 text-[10px] font-bold uppercase tracking-wide flex items-center gap-1.5 pt-1">
                  <CheckCircle2 className="h-3.5 w-3.5" /> 24-Hour Token Verified Valid
                </div>
              </div>

              {/* Set Password Form */}
              <form onSubmit={handleActivate} className="space-y-5">
                <div>
                  <h3 className="text-base font-bold text-white">Set Account Password</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Create a strong password for your Customer Administrator account.
                  </p>
                </div>

                {submitError && (
                  <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-bold flex items-center gap-2">
                    <AlertOctagon className="h-4 w-4 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}

                {successMessage && (
                  <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold flex items-center gap-2 animate-fade-in">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{successMessage}</span>
                  </div>
                )}

                {/* New Password */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">New Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      placeholder="••••••••••••"
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {/* Confirm Password */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">Confirm Password</label>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    placeholder="••••••••••••"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  />
                </div>

                {/* Password Criteria Checklist */}
                <div className="bg-slate-900/60 rounded-lg p-3.5 border border-slate-700/50 space-y-1.5 text-xs">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Password Requirements:</span>
                  <div className="grid grid-cols-2 gap-1 text-[11px]">
                    <span className={`flex items-center gap-1.5 ${hasMinLength ? "text-emerald-400 font-bold" : "text-slate-500"}`}>
                      {hasMinLength ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-slate-600" />} At least 8 characters
                    </span>
                    <span className={`flex items-center gap-1.5 ${hasUppercase ? "text-emerald-400 font-bold" : "text-slate-500"}`}>
                      {hasUppercase ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-slate-600" />} One uppercase letter
                    </span>
                    <span className={`flex items-center gap-1.5 ${hasLowercase ? "text-emerald-400 font-bold" : "text-slate-500"}`}>
                      {hasLowercase ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-slate-600" />} One lowercase letter
                    </span>
                    <span className={`flex items-center gap-1.5 ${hasNumber ? "text-emerald-400 font-bold" : "text-slate-500"}`}>
                      {hasNumber ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-slate-600" />} One number (0-9)
                    </span>
                    <span className={`flex items-center gap-1.5 ${hasSpecial ? "text-emerald-400 font-bold" : "text-slate-500"}`}>
                      {hasSpecial ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-slate-600" />} One special symbol
                    </span>
                    <span className={`flex items-center gap-1.5 ${isMatch ? "text-emerald-400 font-bold" : "text-slate-500"}`}>
                      {isMatch ? <Check className="h-3 w-3" /> : <X className="h-3 w-3 text-slate-600" />} Passwords match
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !isPasswordValid}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-3 text-sm font-bold text-white shadow-lg hover:bg-brand-500 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" /> Activating Account...
                    </>
                  ) : (
                    <>
                      Activate Account & Complete Setup <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
