/**
 * Enterprise Indian Standard Time (IST / Asia/Kolkata) Date Utilities
 */

export function parseUTC(dateStr: string | Date | null | undefined): Date | null {
  if (!dateStr) return null;
  if (dateStr instanceof Date) return dateStr;
  
  // If string does not end with Z or timezone offset, append Z so JavaScript parses it as UTC
  let formatted = dateStr.trim();
  if (formatted.includes(" ") && !formatted.includes("T")) {
    formatted = formatted.replace(" ", "T");
  }
  if (!formatted.endsWith("Z") && !formatted.includes("+") && !formatted.includes("-", 10)) {
    formatted += "Z";
  }
  const parsed = new Date(formatted);
  if (isNaN(parsed.getTime())) {
    const fallback = new Date(dateStr);
    return isNaN(fallback.getTime()) ? null : fallback;
  }
  return parsed;
}

export function formatIST(dateStr: string | Date | null | undefined): string {
  const date = parseUTC(dateStr);
  if (!date || isNaN(date.getTime())) return "N/A";

  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(date);

  return `${formatted} IST`;
}

export function formatISTShort(dateStr: string | Date | null | undefined): string {
  const date = parseUTC(dateStr);
  if (!date || isNaN(date.getTime())) return "N/A";

  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);

  return `${formatted} IST`;
}

export function formatISTTime(dateStr: string | Date | null | undefined): string {
  const date = parseUTC(dateStr);
  if (!date || isNaN(date.getTime())) return "N/A";

  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(date);

  return `${formatted} IST`;
}

export function formatCreatedDate(dateStr: string | Date | null | undefined): { datePart: string; timePart: string; fullIST: string } {
  const date = parseUTC(dateStr);
  if (!date || isNaN(date.getTime())) {
    return { datePart: "N/A", timePart: "", fullIST: "N/A" };
  }

  const datePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  }).format(date);

  const timePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);

  const fullIST = formatIST(date);

  return { datePart, timePart, fullIST };
}
