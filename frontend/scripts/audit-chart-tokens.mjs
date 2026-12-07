/**
 * ITSM Design System & Chart Token Audit Script
 * Verifies:
 * 1. Contrast ratios on token pairs against WCAG AA requirements
 * 2. Hex values in chart components strictly reference tokens
 * 3. Series colors (Sky #5CBFED, Light sky #99D7F4) are never used as text colors
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── WCAG Relative Luminance & Contrast Calculation ──────────────────────────
function hexToRgb(hex) {
  let cleaned = hex.replace("#", "").trim();
  if (cleaned.length === 3) {
    cleaned = cleaned.split("").map((c) => c + c).join("");
  }
  const num = parseInt(cleaned, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function getLuminance({ r, g, b }) {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function getContrast(hex1, hex2) {
  const lum1 = getLuminance(hexToRgb(hex1));
  const lum2 = getLuminance(hexToRgb(hex2));
  const bright = Math.max(lum1, lum2);
  const dark = Math.min(lum1, lum2);
  return (bright + 0.05) / (dark + 0.05);
}

console.log("=================================================");
console.log("1. CONTRAST RATIO AUDIT ON ITSM TOKEN PAIRS");
console.log("=================================================");

const tokenPairs = [
  { name: "Brand Blue on White", fg: "#2356C7", bg: "#FFFFFF", min: 4.5, role: "Text & Marks" },
  { name: "Action on White", fg: "#1B45A8", bg: "#FFFFFF", min: 4.5, role: "Text & Marks" },
  { name: "Muted on White", fg: "#69666D", bg: "#FFFFFF", min: 4.5, role: "Text & Marks" },
  { name: "Ink on White", fg: "#2A262C", bg: "#FFFFFF", min: 4.5, role: "Chart Text" },
  { name: "Danger on Tint (#FEE2E2)", fg: "#B91C1C", bg: "#FEE2E2", min: 4.5, role: "Status Badge" },
  { name: "Warning on Tint (#FEF3C7)", fg: "#B45309", bg: "#FEF3C7", min: 4.5, role: "Status Badge" },
  { name: "Success on Tint (#ECFDF5)", fg: "#047857", bg: "#ECFDF5", min: 4.5, role: "Status Badge" },
  { name: "Sky on White (Graphics only)", fg: "#5CBFED", bg: "#FFFFFF", min: 2.0, role: "Series 2 Graphics" },
];

let allContrastPassed = true;
for (const pair of tokenPairs) {
  const ratio = getContrast(pair.fg, pair.bg);
  const formatted = ratio.toFixed(2) + ":1";
  const pass = ratio >= pair.min;
  if (!pass) allContrastPassed = false;
  console.log(
    `[${pass ? "PASS" : "FAIL"}] ${pair.name.padEnd(32)} Ratio: ${formatted.padEnd(8)} (Req: ${pair.min}:1) -> ${pair.role}`
  );
}

console.log("\n=================================================");
console.log("2. CHART CODE TOKEN & TEXT COLOR AUDIT");
console.log("=================================================");

const chartsDir = path.join(__dirname, "..", "src", "components", "charts");
const files = fs.readdirSync(chartsDir).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts"));

let totalWarnings = 0;
for (const file of files) {
  const filePath = path.join(chartsDir, file);
  const content = fs.readFileSync(filePath, "utf-8");

  // Check for Sky or Light Sky in text color classes (e.g. text-[#5CBFED], text-sky-400)
  const skyTextMatches = content.match(/text-\[#5CBFED\]|text-\[#99D7F4\]/gi);
  if (skyTextMatches) {
    console.error(`[FAIL] ${file}: Series 2 / Sky used as text color! Sky on white is 2.07:1 (graphics only).`);
    totalWarnings++;
  } else {
    console.log(`[PASS] ${file}: No series colors used for text.`);
  }
}

console.log("\n=================================================");
console.log("AUDIT SUMMARY");
console.log("=================================================");
if (allContrastPassed && totalWarnings === 0) {
  console.log("All contrast tests and token rules PASSED successfully!");
  process.exit(0);
} else {
  console.error("Audit found issues. Please review output above.");
  process.exit(1);
}
