import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Shield, User, ArrowRight, ArrowLeft, Mail, AlertCircle, RefreshCw, CheckCircle2 } from "lucide-react";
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

export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (cooldown > 0) {
      timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim()) {
      setError("Please enter your registered email address or username.");
      return;
    }

    setLoading(true);
    try {
      await api.post("/auth/forgot-password", {
        username_or_email: identifier.trim(),
      });
      setIsSuccess(true);
      setCooldown(60);
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          "Failed to request password reset. Please contact your IT Administrator."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || loading) return;
    setError(null);
    setLoading(true);
    try {
      await api.post("/auth/resend-reset-link", {
        username_or_email: identifier.trim(),
      });
      setCooldown(60);
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          "Failed to resend reset link. Please try again later."
      );
    } finally {
      setLoading(false);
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
            Account Security.
            <br />
            Seamless Recovery.
            <br />
            Protected <span className="text-[#3B82F6]">Access.</span>
          </h1>
          <p className="text-slate-400 text-sm sm:text-base font-normal mt-5 leading-relaxed max-w-md">
            Only admin-onboarded candidates can reset their password. Enter your registered credentials to receive recovery instructions.
          </p>
        </div>

        <div className="relative z-10 text-xs text-slate-500 font-medium">
          © 2026 Enterprise ITSM Platform. All rights reserved.
        </div>
      </div>

      {/* Right Form Side */}
      <div className="lg:col-span-6 xl:col-span-6 bg-white p-6 sm:p-12 lg:p-16 flex items-center justify-center">
        <div className="w-full max-w-md space-y-6">
          {/* Card Header */}
          <div className="text-center">
            <div className="inline-flex items-center justify-center mb-2">
              {isSuccess ? (
                <div className="inline-flex items-center justify-center w-14 h-14 rounded-lg bg-emerald-50 text-emerald-600 mb-2">
                  <Mail className="h-7 w-7" />
                </div>
              ) : (
                <ItsmLogo variant="light" size="lg" />
              )}
            </div>
            <p className="text-sm font-bold text-slate-700 mt-1">
              {isSuccess ? "Check your email" : "Forgot your password?"}
            </p>
            <p className="text-xs sm:text-sm text-slate-500 font-normal mt-1.5 leading-relaxed">
              {isSuccess
                ? "If an account exists with the provided email address, we've sent instructions to reset your password."
                : "Enter your registered email address or username and we'll send you instructions to reset your password."}
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <div className="leading-snug">{error}</div>
            </div>
          )}

          {!isSuccess ? (
            <form onSubmit={handleSubmit} className="space-y-4 pt-2">
              <div>
                <label htmlFor="identifier" className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                  Email Address Or Username
                </label>
                <div className="relative rounded-lg bg-[#F8FAFC] border border-slate-200 focus-within:border-brand-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500/20 transition shadow-2xs">
                  <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    id="identifier"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-transparent text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-none"
                    placeholder="user@company.com"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white py-3 text-sm font-extrabold shadow-md shadow-blue-900/10 flex items-center justify-center gap-2 transition active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {loading ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin text-white" />
                    Processing...
                  </>
                ) : (
                  <>
                    Send Reset Instructions <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <div className="text-center pt-2">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 transition"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                </Link>
              </div>
            </form>
          ) : (
            <div className="space-y-4 pt-2">
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                Reset instructions sent. Please check your inbox.
              </div>

              <button
                type="button"
                onClick={handleResend}
                disabled={cooldown > 0 || loading}
                className="w-full rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 py-2.5 text-xs font-bold flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {loading ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Resending...
                  </>
                ) : cooldown > 0 ? (
                  `Didn't receive the email? Resend (${cooldown}s)`
                ) : (
                  "Didn't receive the email? Resend"
                )}
              </button>

              <div className="text-center pt-2">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 transition"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
