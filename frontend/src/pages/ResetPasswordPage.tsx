import { useState, useEffect, useRef } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import { Shield, Eye, EyeOff, Check, X, AlertCircle, CheckCircle2, ArrowRight, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { ItsmLogo } from "../components/ItsmLogo";

function ParticleBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = canvas.parentElement?.clientWidth || window.innerWidth / 2);
    let height = (canvas.height = canvas.parentElement?.clientHeight || window.innerHeight);

    const handleResize = () => {
      if (!canvas || !canvas.parentElement) return;
      width = canvas.width = canvas.parentElement.clientWidth;
      height = canvas.height = canvas.parentElement.clientHeight;
    };
    window.addEventListener("resize", handleResize);

    const particleCount = 80;
    const particles: {
      x: number;
      y: number;
      vx: number;
      vy: number;
      radius: number;
      alpha: number;
    }[] = [];

    for (let i = 0; i < particleCount; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        radius: Math.random() * 1.8 + 0.8,
        alpha: Math.random() * 0.65 + 0.2,
      });
    }

    let step = 0;

    const render = () => {
      step += 0.008;
      ctx.clearRect(0, 0, width, height);

      ctx.beginPath();
      ctx.strokeStyle = "rgba(37, 99, 235, 0.2)";
      ctx.lineWidth = 1.2;
      for (let x = 0; x <= width; x += 8) {
        const waveY = height * 0.72 + Math.sin(x * 0.007 + step) * 35 + Math.cos(x * 0.003 + step * 0.5) * 20;
        if (x === 0) ctx.moveTo(x, waveY);
        else ctx.lineTo(x, waveY);
      }
      ctx.stroke();

      ctx.beginPath();
      ctx.strokeStyle = "rgba(59, 130, 246, 0.28)";
      ctx.lineWidth = 1.5;
      for (let x = 0; x <= width; x += 8) {
        const waveY2 = height * 0.8 + Math.sin(x * 0.005 - step * 1.2) * 45 + Math.sin(x * 0.01 + step) * 15;
        if (x === 0) ctx.moveTo(x, waveY2);
        else ctx.lineTo(x, waveY2);
      }
      ctx.stroke();

      for (let i = 0; i < particles.length; i++) {
        for (let j = i + 1; j < particles.length; j++) {
          const dx = particles[i].x - particles[j].x;
          const dy = particles[i].y - particles[j].y;
          const dist = Math.sqrt(dx * dx + dy * dy);

          if (dist < 115) {
            const lineAlpha = (1 - dist / 115) * 0.22;
            ctx.beginPath();
            ctx.strokeStyle = `rgba(59, 130, 246, ${lineAlpha})`;
            ctx.lineWidth = 0.8;
            ctx.moveTo(particles[i].x, particles[i].y);
            ctx.lineTo(particles[j].x, particles[j].y);
            ctx.stroke();
          }
        }
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;

        if (p.x < 0) p.x = width;
        if (p.x > width) p.x = 0;
        if (p.y < 0) p.y = height;
        if (p.y > height) p.y = 0;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(147, 197, 253, ${p.alpha})`;
        ctx.shadowBlur = 10;
        ctx.shadowColor = "rgba(59, 130, 246, 0.9)";
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener("resize", handleResize);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none z-0 opacity-90"
    />
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const navigate = useNavigate();

  const [validating, setValidating] = useState(true);
  const [isTokenValid, setIsTokenValid] = useState(false);
  const [userInfo, setUserInfo] = useState<{ email?: string; full_name?: string } | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  // Token Validation on Mount
  useEffect(() => {
    if (!token) {
      setValidating(false);
      setIsTokenValid(false);
      return;
    }

    let isMounted = true;
    api
      .get("/auth/validate-reset-token", { params: { token } })
      .then((res) => {
        if (isMounted) {
          setIsTokenValid(res.data?.valid === true);
          setUserInfo({ email: res.data?.email, full_name: res.data?.full_name });
        }
      })
      .catch(() => {
        if (isMounted) {
          setIsTokenValid(false);
        }
      })
      .finally(() => {
        if (isMounted) setValidating(false);
      });

    return () => {
      isMounted = false;
    };
  }, [token]);

  // Live password requirements
  const hasMinLength = newPassword.length >= 8;
  const hasUppercase = /[A-Z]/.test(newPassword);
  const hasLowercase = /[a-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSpecial = /[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/.test(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const isFormValid =
    hasMinLength &&
    hasUppercase &&
    hasLowercase &&
    hasNumber &&
    hasSpecial &&
    passwordsMatch;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid || submitting) return;

    setError(null);
    setSubmitting(true);

    try {
      await api.post("/auth/reset-password", {
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setIsSuccess(true);
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          "Failed to reset password. The link may have expired or is invalid."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-white font-sans">
      {/* Left Branding Side */}
      <div className="lg:col-span-6 xl:col-span-6 bg-gradient-to-br from-[#040B1E] via-[#020815] to-[#01040A] p-8 lg:p-14 flex flex-col justify-between relative overflow-hidden text-white min-h-[550px]">
        <ParticleBackground />

        <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute top-1/3 -right-24 w-80 h-80 bg-[#1B45A8]/15 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10">
          <ItsmLogo variant="dark" size="lg" />
          <div className="w-10 h-0.5 bg-[#2356C7] rounded-full mt-2" />
        </div>

        <div className="relative z-10 my-auto py-12 max-w-xl">
          <h1 className="text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-[1.15]">
            Secure Password.
            <br />
            Enhanced Protection.
            <br />
            Enterprise <span className="text-[#3B82F6]">Access.</span>
          </h1>
          <p className="text-slate-400 text-sm sm:text-base font-normal mt-5 leading-relaxed max-w-md">
            Set a strong password meeting enterprise security standards to unlock your workspace.
          </p>
        </div>

        <div className="relative z-10 text-xs text-slate-500 font-medium">
          © 2026 Enterprise ITSM Platform. All rights reserved.
        </div>
      </div>

      {/* Right Form Side */}
      <div className="lg:col-span-6 xl:col-span-6 bg-white p-6 sm:p-12 lg:p-16 flex items-center justify-center">
        <div className="w-full max-w-md space-y-6">
          {/* Loading State */}
          {validating && (
            <div className="text-center py-12 space-y-4">
              <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-brand-600 border-r-transparent" />
              <p className="text-sm font-semibold text-slate-600">
                Verifying password reset token...
              </p>
            </div>
          )}

          {/* Invalid or Expired Token State */}
          {!validating && !isTokenValid && !isSuccess && (
            <div className="text-center space-y-6">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-lg bg-red-100 text-red-600 mb-2">
                <AlertCircle className="h-7 w-7" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Reset link expired
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                This password reset link is invalid or has expired.
              </p>
              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => navigate("/forgot-password")}
                  className="w-full rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white py-3 text-sm font-extrabold shadow-md shadow-blue-900/10 transition active:scale-[0.99] cursor-pointer"
                >
                  Request a New Reset Link
                </button>
              </div>
            </div>
          )}

          {/* Success State */}
          {!validating && isSuccess && (
            <div className="text-center space-y-6">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-lg bg-emerald-100 text-emerald-600 mb-2">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Password Reset Successful
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Your password has been updated successfully. You can now sign in with your new credentials.
              </p>
              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => navigate("/login")}
                  className="w-full rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white py-3 text-sm font-extrabold shadow-md shadow-blue-900/10 transition active:scale-[0.99] cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            </div>
          )}

          {/* Valid Token Form State */}
          {!validating && isTokenValid && !isSuccess && (
            <div className="space-y-6">
              <div className="text-center">
                <div className="inline-flex items-center justify-center mb-3">
                  <ItsmLogo variant="light" size="lg" />
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                  Create a new password
                </h2>
                {userInfo?.full_name && (
                  <p className="text-xs font-bold text-slate-600 mt-1">
                    Account: {userInfo.full_name} ({userInfo.email})
                  </p>
                )}
              </div>

              {error && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {/* New Password */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    New Password
                  </label>
                  <div className="relative rounded-lg bg-[#F8FAFC] border border-slate-200 focus-within:border-brand-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500/20 transition shadow-2xs">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full pl-4 pr-11 py-2.5 bg-transparent text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-none"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className="absolute right-3.5 top-3.5 text-slate-400 hover:text-slate-700 transition cursor-pointer p-0.5"
                    >
                      {showNewPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Confirm New Password */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Confirm New Password
                  </label>
                  <div className="relative rounded-lg bg-[#F8FAFC] border border-slate-200 focus-within:border-brand-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500/20 transition shadow-2xs">
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full pl-4 pr-11 py-2.5 bg-transparent text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-none"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-3.5 top-3.5 text-slate-400 hover:text-slate-700 transition cursor-pointer p-0.5"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {confirmPassword.length > 0 && !passwordsMatch && (
                    <p className="text-[11px] text-red-600 font-semibold mt-1">
                      Passwords do not match.
                    </p>
                  )}
                </div>

                {/* Password Requirements Checklist */}
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-2">
                    Password Requirements:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs font-medium">
                    <div className={`flex items-center gap-1.5 ${hasMinLength ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                      {hasMinLength ? <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <X className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                      Minimum 8 characters
                    </div>
                    <div className={`flex items-center gap-1.5 ${hasUppercase ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                      {hasUppercase ? <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <X className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                      At least 1 uppercase (A-Z)
                    </div>
                    <div className={`flex items-center gap-1.5 ${hasLowercase ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                      {hasLowercase ? <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <X className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                      At least 1 lowercase (a-z)
                    </div>
                    <div className={`flex items-center gap-1.5 ${hasNumber ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                      {hasNumber ? <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <X className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                      At least 1 number (0-9)
                    </div>
                    <div className={`flex items-center gap-1.5 ${hasSpecial ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                      {hasSpecial ? <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <X className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                      At least 1 special char (!@#$)
                    </div>
                    <div className={`flex items-center gap-1.5 ${passwordsMatch ? "text-emerald-700 font-semibold" : "text-slate-500"}`}>
                      {passwordsMatch ? <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : <X className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                      Passwords match
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!isFormValid || submitting}
                  className="w-full rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white py-3 text-sm font-extrabold shadow-md shadow-blue-900/10 flex items-center justify-center gap-2 transition active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin text-white" />
                      Updating Password...
                    </>
                  ) : (
                    <>
                      Reset Password <ArrowRight className="h-4 w-4" />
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
