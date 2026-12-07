import React from "react";
import itsmLogoPng from "../assets/itsm-logo.png";

export interface ItsmLogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  variant?: "dark" | "light"; // dark = on dark background (white text), light = on white background (ink text)
  showText?: boolean;
}

/**
 * High-fidelity ITSM Logo Component
 * Strictly derived from the ITSM Brand Guidelines v1.0 and PDF specifications:
 * - 4 dominoes / leaning books (Light Sky -> Azure -> Brand Blue -> Deep Blue)
 * - Base shelf in Tint
 * - "ITSM." wordmark with Brand Blue terminal dot
 */
export const ItsmLogo: React.FC<ItsmLogoProps> = ({
  className = "",
  size = "md",
  variant = "dark",
  showText = true,
}) => {
  const heightClass =
    size === "sm" ? "h-6" : size === "lg" ? "h-10" : "h-7";

  if (!showText) {
    // Icon-only mark (SVG for crisp responsive scaling)
    return (
      <svg
        viewBox="0 0 320 262"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${heightClass} w-auto shrink-0 ${className}`}
        aria-label="ITSM"
      >
        {/* Base Shelf */}
        <rect x="0" y="234" width="315" height="24" rx="12" fill="#BEE8FA" />

        {/* Bar 1 (Tilted 45deg) - Light Sky */}
        <rect
          x="38"
          y="158"
          width="62"
          height="145"
          rx="18"
          transform="rotate(-44 38 158)"
          fill="#5CBFED"
        />

        {/* Bar 2 (Tilted 62deg) - Azure */}
        <rect
          x="100"
          y="118"
          width="62"
          height="170"
          rx="18"
          transform="rotate(-28 100 118)"
          fill="#459BDF"
        />

        {/* Bar 3 (Tilted 78deg) - Brand Blue */}
        <rect
          x="165"
          y="70"
          width="62"
          height="198"
          rx="18"
          transform="rotate(-12 165 70)"
          fill="#2356C7"
        />

        {/* Bar 4 (Upright 90deg) - Deep Blue */}
        <rect x="228" y="12" width="68" height="226" rx="20" fill="#153784" />
      </svg>
    );
  }

  // When variant is "dark" (e.g. sidebar with dark background), itsm-logo.png has white text
  if (variant === "dark") {
    return (
      <img
        src={itsmLogoPng}
        alt="ITSM."
        className={`${heightClass} w-auto object-contain shrink-0 ${className}`}
      />
    );
  }

  // Light variant: SVG with Ink text for light backgrounds
  return (
    <div className={`flex items-center gap-2.5 shrink-0 ${className}`}>
      <svg
        viewBox="0 0 320 262"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${heightClass} w-auto shrink-0`}
        aria-hidden="true"
      >
        <rect x="0" y="234" width="315" height="24" rx="12" fill="#BEE8FA" />
        <rect
          x="38"
          y="158"
          width="62"
          height="145"
          rx="18"
          transform="rotate(-44 38 158)"
          fill="#5CBFED"
        />
        <rect
          x="100"
          y="118"
          width="62"
          height="170"
          rx="18"
          transform="rotate(-28 100 118)"
          fill="#459BDF"
        />
        <rect
          x="165"
          y="70"
          width="62"
          height="198"
          rx="18"
          transform="rotate(-12 165 70)"
          fill="#2356C7"
        />
        <rect x="228" y="12" width="68" height="226" rx="20" fill="#153784" />
      </svg>
      <div className="font-bold tracking-tight text-[#2A262C] flex items-baseline leading-none text-[20px]">
        <span>ITSM</span>
        <span className="text-[#2356C7] font-black text-[24px]">.</span>
      </div>
    </div>
  );
};
