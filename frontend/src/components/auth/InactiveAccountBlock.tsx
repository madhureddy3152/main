import React from "react";
import { Lock } from "lucide-react";

export interface InactiveAccountBlockProps {
  accountName: string;
  accountCode?: string;
  accountType?: "customer" | "user" | string;
  message?: string;
  onBackToLogin: () => void;
}

export function InactiveAccountBlock({
  accountName,
  accountCode,
  accountType,
  message,
  onBackToLogin
}: InactiveAccountBlockProps) {
  const isCustomer = accountType === "customer";
  const displayTitle = isCustomer ? "Customer Account Inactive" : "User Account Inactive";

  const defaultBody = isCustomer
    ? `The customer organization "${accountName}"${accountCode && accountCode !== "N/A" ? ` (code ${accountCode})` : ""} has been deactivated or deleted. Contact your MSP administrator to restore access.`
    : `The account "${accountName}"${accountCode && accountCode !== "N/A" ? ` (code ${accountCode})` : ""} has been deactivated. Contact your administrator to restore access.`;

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[#07090E] text-white font-sans p-4 sm:p-6 selection:bg-red-500/30">
      {/* Centered Modal Card */}
      <div className="relative w-full max-w-[440px] rounded-lg bg-[#12141A] border border-white/[0.08] shadow-[0_24px_50px_rgba(0,0,0,0.8)] p-7 sm:p-8 flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-200">
        
        {/* Danger-tinted Lock Icon */}
        <div className="h-14 w-14 rounded-full bg-[#2A1215] border border-red-800/40 flex items-center justify-center mb-6 shadow-inner ring-4 ring-red-950/30">
          <Lock className="h-6 w-6 text-red-400 stroke-[2.2]" />
        </div>

        {/* Heading */}
        <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight mb-2.5">
          {displayTitle}
        </h1>

        {/* Body Description */}
        <p className="text-[13px] sm:text-sm text-slate-300 leading-relaxed max-w-[360px] mb-6">
          {message || defaultBody}
        </p>

        {/* Status Pill */}
        <div className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-[#181A22] rounded-lg border border-white/[0.06] mb-4 shadow-sm">
          <span className="h-2 w-2 rounded-full bg-[#EF4444] inline-block shadow-[0_0_8px_rgba(239,68,68,0.8)]" />
          <span className="text-[#F87171] text-xs sm:text-[13px] font-semibold tracking-wide uppercase">
            Access Disabled / Inactive
          </span>
        </div>

        {/* Single Button: Back to login */}
        <button
          type="button"
          onClick={onBackToLogin}
          className="w-full py-3.5 px-4 bg-[#1F222C] hover:bg-[#2A2E3B] active:scale-[0.99] border border-white/[0.1] rounded-lg text-white font-medium text-xs sm:text-sm transition-all duration-150 cursor-pointer shadow-md mb-6 hover:border-white/20"
        >
          Back to Login
        </button>

        {/* Footer note */}
        <p className="text-[11px] sm:text-xs text-slate-500 font-normal">
          Need help? Contact your workspace or MSP system administrator.
        </p>
      </div>
    </div>
  );
}
