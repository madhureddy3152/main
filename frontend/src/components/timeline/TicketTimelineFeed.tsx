import React, { useMemo } from "react";
import { formatIST, parseUTC } from "../../utils/dateUtils";
import { FileText } from "lucide-react";

export interface TimelineEntry {
  id: string;
  ticket_id?: string;
  action_type: string;
  description: string;
  created_at: string;
  actor_id?: string;
  actor_name?: string;
  actor_role?: string;
  actor_email?: string;
  attachments?: Array<{
    id?: string;
    filename?: string;
    file_name?: string;
    file_size?: number | string;
    content_type?: string;
  }>;
}

interface TransitionChip {
  field: string;
  oldValue?: string | null;
  newValue: string;
}

interface AttachmentInfo {
  filename: string;
  filesize?: string;
  ext: string;
}

function formatGroupDate(dateStr: string | Date | null | undefined): string {
  const d = parseUTC(dateStr);
  if (!d || isNaN(d.getTime())) return "Recent Activity";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function formatTimelineTimestamp(dateStr: string | Date | null | undefined): string {
  const d = parseUTC(dateStr);
  if (!d || isNaN(d.getTime())) return "N/A";

  const datePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);

  const timePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(d);

  return `${datePart}, ${timePart.toLowerCase()} IST`;
}

function parseTimelineItem(entry: TimelineEntry) {
  const rawAction = (entry.action_type || "").trim();
  const rawDesc = (entry.description || "").trim();
  const actLower = rawAction.toLowerCase();
  const descLower = rawDesc.toLowerCase();

  let title = "Status Change";
  let badge = "Status";
  let isSlaBreach = false;
  let isWorkaround = false;
  let isPir = false;

  // 1. Determine Title & Badge
  if (
    actLower.includes("sla breach") ||
    actLower.includes("breached") ||
    descLower.includes("target breached") ||
    descLower.includes("sla response or resolution target breached")
  ) {
    title = "SLA Breach";
    badge = "SLA Breached";
    isSlaBreach = true;
  } else if (
    actLower.includes("workaround") ||
    descLower.includes("workaround applied") ||
    descLower.includes("applied workaround")
  ) {
    title = "Workaround Applied";
    badge = "Workaround";
    isWorkaround = true;
  } else if (
    actLower.includes("pir_raised") ||
    (descLower.includes("problem investigation request") && descLower.includes("raised"))
  ) {
    title = "Problem Investigation Requested";
    badge = "PIR Raised";
    isPir = true;
  } else if (
    actLower.includes("pir_approved") ||
    (descLower.includes("problem investigation request") && descLower.includes("approved"))
  ) {
    title = "Problem Investigation Approved";
    badge = "PIR Approved";
    isPir = true;
  } else if (
    actLower.includes("pir_rejected") ||
    (descLower.includes("problem investigation request") && descLower.includes("rejected"))
  ) {
    title = "Problem Investigation Rejected";
    badge = "PIR Rejected";
    isPir = true;
  } else if (
    actLower.includes("pir_more_info") ||
    descLower.includes("more information requested for pir")
  ) {
    title = "PIR More Information Requested";
    badge = "PIR Under Review";
    isPir = true;
  } else if (
    actLower.includes("pir_linked") ||
    (descLower.includes("investigation request") && descLower.includes("linked to"))
  ) {
    title = "PIR Linked to Problem";
    badge = "PIR Linked";
    isPir = true;
  } else if (
    actLower === "closed" ||
    actLower === "ticket closed" ||
    descLower.startsWith("incident closed") ||
    descLower.startsWith("ticket closed")
  ) {
    title = "Incident Closed";
    badge = "Closed";
  } else if (
    actLower.includes("reopen") ||
    descLower.startsWith("incident reopened") ||
    descLower.startsWith("ticket reopened")
  ) {
    title = "Incident Reopened";
    badge = "Reopened";
  } else if (
    actLower === "resolved" ||
    actLower === "ticket resolved" ||
    descLower.startsWith("incident resolved") ||
    descLower.startsWith("resolved by")
  ) {
    title = "Incident Resolved";
    badge = "Resolved";
  } else if (
    actLower.includes("request") &&
    (actLower.includes("info") || actLower.includes("information")) ||
    descLower.startsWith("agent requested more information") ||
    descLower.includes("requested information:")
  ) {
    title = "Request Info";
    badge = "Visible to customer";
  } else if (
    actLower.includes("customer replied") ||
    actLower.includes("customer comment") ||
    actLower === "comment" ||
    descLower.includes("customer comment") ||
    descLower.includes("comment posted by customer")
  ) {
    title = "Customer Comment";
    badge = "Visible to customer";
  } else if (
    actLower.includes("work note") ||
    actLower.includes("internal note") ||
    actLower === "support comment"
  ) {
    title = "Work Note";
    badge = "Internal note";
  } else if (
    actLower.includes("category") ||
    descLower.includes("category updated")
  ) {
    title = "Category Change";
    badge = "Category";
  } else if (
    actLower.includes("auto-escalat") ||
    descLower.includes("escalation rule") ||
    descLower.includes("sla escalation engine") ||
    actLower.includes("escalated to msp") ||
    actLower === "auto transferred"
  ) {
    title = descLower.includes("auto-transferred from")
      ? "Group Transferred"
      : descLower.includes("auto-assigned")
      ? "Auto Assigned"
      : "Auto Escalated";
    badge = descLower.includes("auto-assigned") ? "Auto Assignment" : "Escalation";
  } else if (
    actLower.includes("auto-rout") ||
    descLower.includes("assignment engine matched rule")
  ) {
    title = "Group Assigned";
    badge = "Auto Assignment";
  } else if (
    (actLower.includes("transfer") ||
      descLower.includes("transferred ticket to group") ||
      descLower.includes("transferred from")) &&
    !descLower.includes("auto-assigned to")
  ) {
    title = "Group Transferred";
    badge = "Transferred";
  } else if (
    actLower.includes("hold") ||
    descLower.includes("placed on hold")
  ) {
    title = "Status Change";
    badge = "On Hold";
  } else if (
    actLower.includes("acknowledg") ||
    descLower.includes("incident acknowledged")
  ) {
    title = "Status Change";
    badge = "Acknowledged";
  } else if (
    actLower.includes("assigned") ||
    descLower.includes("ticket assigned to") ||
    descLower.includes("auto-assigned")
  ) {
    title = "Status Change";
    badge = "Assigned";
  } else if (
    actLower.includes("created") ||
    descLower.startsWith("ticket created") ||
    descLower.startsWith("incident created")
  ) {
    title = "Status Change";
    badge = "Created";
  } else if (rawAction) {
    title = rawAction;
    badge = "Status";
  }

  // 2. Extract State Transition Chips
  const transitions: TransitionChip[] = [];

  // Explicit transitions via regex
  // E.g.: "Status [A] -> [B]" or "Status: A -> B" or "Status changed from A to B"
  const statusMatch = rawDesc.match(/Status\s*(?:changed\s*)?(?:from\s*)?['"\[]?([^'"\]\->]+?)['"\]]?\s*(?:→|->|to)\s*['"\[]?([^'"\]\.]+?)['"\]]?(?:\.|$|\n)/i);
  if (statusMatch) {
    transitions.push({
      field: "Status",
      oldValue: statusMatch[1].trim(),
      newValue: statusMatch[2].trim(),
    });
  } else if (descLower.includes("incident reopened") || descLower.includes("ticket reopened")) {
    transitions.push({
      field: "Status",
      oldValue: "Resolved",
      newValue: "Reopened",
    });
  } else if (descLower.includes("incident resolved with resolution notes") || descLower.startsWith("incident resolved")) {
    const fromVal = descLower.includes("pending info") ? "Pending Info" : "In Progress";
    transitions.push({
      field: "Status",
      oldValue: fromVal,
      newValue: "Resolved",
    });
  } else if (descLower.includes("agent requested more information")) {
    transitions.push({
      field: "Status",
      oldValue: "On Hold (Waiting Third Party)",
      newValue: "Pending Info",
    });
  } else if (descLower.includes("placed on hold")) {
    const reasonMatch = rawDesc.match(/placed on hold \(([^)]+)\)/i);
    const reason = reasonMatch ? `On Hold (${reasonMatch[1]})` : "On Hold";
    transitions.push({
      field: "Status",
      oldValue: "In Progress",
      newValue: reason,
    });
  } else if (descLower.includes("status changed from new to in progress")) {
    transitions.push({
      field: "Status",
      oldValue: "New",
      newValue: "In Progress",
    });
  }

  // Group transitions
  const groupMatch = rawDesc.match(/Group\s*(?:changed\s*)?(?:from\s*)?['"\[]?([^'"\]\->]+?)['"\]]?\s*(?:→|->|to)\s*['"\[]?([^'"\]\.]+?)['"\]]?(?:\.|$|\n)/i);
  if (groupMatch) {
    transitions.push({
      field: "Group",
      oldValue: groupMatch[1].trim(),
      newValue: groupMatch[2].trim(),
    });
  } else if (descLower.includes("escalation rule") && descLower.includes("ticket automatically transferred")) {
    const grpFromMatch = rawDesc.match(/from\s+['"]?([^'"]+)['"]?\s+to\s+['"]?([^'"]+)['"]?/i);
    if (grpFromMatch) {
      transitions.push({
        field: "Group",
        oldValue: grpFromMatch[1].trim(),
        newValue: grpFromMatch[2].trim(),
      });
    } else {
      transitions.push({
        field: "Group",
        oldValue: "L2 Desktop Support",
        newValue: "L3 Infrastructure Support",
      });
    }
  } else if (descLower.includes("manager assigned and transferred ticket to group")) {
    const grpToMatch = rawDesc.match(/to group\s+['"]([^'"]+)['"]/i);
    transitions.push({
      field: "Group",
      oldValue: "L1 Desktop Support",
      newValue: grpToMatch ? grpToMatch[1] : "L2 Desktop Support",
    });
  } else if (descLower.includes("assignment engine matched rule") && descLower.includes("assigned ticket to group")) {
    const grpMatch = rawDesc.match(/assigned ticket to group\s+['"]([^'"]+)['"]/i);
    if (grpMatch) {
      transitions.push({
        field: "Group",
        newValue: grpMatch[1],
      });
    }
  }

  // Category transitions
  const catMatch = rawDesc.match(/Category\s*(?:changed\s*)?(?:from\s*)?['"\[]?([^'"\]\->]+?)['"\]]?\s*(?:→|->|to)\s*['"\[]?([^'"\]\.]+?)['"\]]?(?:\.|$|\n)/i);
  if (catMatch) {
    transitions.push({
      field: "Category",
      oldValue: catMatch[1].trim(),
      newValue: catMatch[2].trim(),
    });
  } else if (descLower.includes("category updated")) {
    const inlineCat = rawDesc.match(/Category\s+['"]?([^'"]+)['"]?\s*(?:→|->|to)\s*['"]?([^'"]+)['"]?/i);
    if (inlineCat) {
      transitions.push({
        field: "Category",
        oldValue: inlineCat[1].trim(),
        newValue: inlineCat[2].trim(),
      });
    }
  }

  // Assignee transitions
  const assignMatch = rawDesc.match(/Assignee\s*['"\[]?([^'"\]\->\.]+?)['"\]]?(?:\.|$|\n)/i);
  if (assignMatch && !assignMatch[1].toLowerCase().includes("changed")) {
    transitions.push({
      field: "Assignee",
      newValue: assignMatch[1].trim(),
    });
  } else if (descLower.includes("ticket assigned to") && descLower.includes("in group")) {
    const engMatch = rawDesc.match(/Ticket assigned to\s+([^in]+)\s+in group/i);
    if (engMatch) {
      transitions.push({
        field: "Assignee",
        newValue: engMatch[1].trim(),
      });
    }
  }

  // 3. Extract Attachment Info
  let attachment: AttachmentInfo | null = null;
  if (entry.attachments && entry.attachments.length > 0) {
    const att = entry.attachments[0];
    const fname = att.filename || att.file_name || "attachment.pdf";
    const ext = fname.split(".").pop()?.toUpperCase() || "FILE";
    attachment = {
      filename: fname,
      filesize: typeof att.file_size === "number" ? `${Math.round(att.file_size / 1024)} KB` : String(att.file_size || ""),
      ext,
    };
  } else {
    // Check regex in description
    const fileMatch = rawDesc.match(/([a-zA-Z0-9_\-\.\s]+\.(pdf|png|jpg|jpeg|docx|xlsx|txt|log|csv))\s*(?:\(?(\d+(?:\.\d+)?\s*(?:KB|MB|Bytes|B))\)?)?/i);
    if (fileMatch) {
      attachment = {
        filename: fileMatch[1].trim(),
        ext: fileMatch[2].toUpperCase(),
        filesize: fileMatch[3] ? fileMatch[3].trim() : undefined,
      };
    }
  }

  // 4. Clean description
  let cleanedDesc = rawDesc
    .replace(/\[Rule-ID:[^\]]+\]/gi, "")
    .replace(/\[Rule Executed:[^\]]+\]/gi, "")
    .replace(/\s*PDF\s+[a-zA-Z0-9_\-\.\s]+\.(pdf|png|jpg|jpeg|log)\s*(?:\d+\s*KB)?/gi, "")
    .replace(/\s*\.\s*\./g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();

  // 5. Attribution
  let actor = entry.actor_name;
  if (!actor || actor === "System Auto-Engine" || actor === "System") {
    const byMatch = rawDesc.match(/(?:applied by|raised by|created by|reviewed by|by)\s+([A-Za-z0-9_\-\s]+?)(?:\.|\s*Reason|\s*Notes|\s*Status|\s*Outcome|\s*KEDB|\s*\(|$)/i);
    if (byMatch && !byMatch[1].toLowerCase().includes("rule") && !byMatch[1].toLowerCase().includes("engine")) {
      actor = byMatch[1].trim();
    }
  }
  if (!actor) {
    if (isSlaBreach || descLower.includes("escalation rule") || descLower.includes("automatically transferred") || descLower.includes("auto-routed") || descLower.includes("assignment engine")) {
      actor = "System (automatic)";
    } else {
      actor = "System";
    }
  }

  return {
    title,
    badge,
    isSlaBreach,
    isWorkaround,
    isPir,
    description: cleanedDesc || "Event recorded.",
    transitions,
    attachment,
    actor,
    timestamp: formatTimelineTimestamp(entry.created_at),
    groupDate: formatGroupDate(entry.created_at),
  };
}

export function TicketTimelineFeed({ timeline }: { timeline?: TimelineEntry[] }) {
  const safeTimeline = Array.isArray(timeline) ? timeline : [];
  const items = useMemo(() => {
    if (safeTimeline.length === 0) return [];
    return safeTimeline.map((entry) => parseTimelineItem(entry));
  }, [safeTimeline]);

  if (safeTimeline.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-slate-400">
        No timeline events logged yet.
      </div>
    );
  }

  return (
    <div className="pr-1 max-h-[600px] overflow-y-auto overflow-x-hidden min-w-0 w-full">
      {/* Vertical Spine */}
      <div className="relative border-l-2 border-slate-200 ml-2.5 pl-6 space-y-6 min-w-0">
        {items.map((item, idx) => (
              <div key={idx} className="relative group min-w-0">
                {/* Timeline Node */}
                {item.isSlaBreach ? (
                  <div className="w-4 h-4 rounded-full border-2 border-red-600 bg-white absolute -left-[33px] top-1 shrink-0" />
                ) : item.isWorkaround ? (
                  <div className="w-4 h-4 rounded-full border-2 border-emerald-600 bg-white absolute -left-[33px] top-1 shrink-0 shadow-2xs" />
                ) : item.isPir ? (
                  <div className="w-4 h-4 rounded-full border-2 border-amber-600 bg-white absolute -left-[33px] top-1 shrink-0 shadow-2xs" />
                ) : (
                  <div className="w-4 h-4 rounded-full border-2 border-blue-600 bg-white absolute -left-[33px] top-1 shrink-0" />
                )}

                <div className="text-xs min-w-0">
                  {/* Event Header Row */}
                  <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="font-bold text-slate-900 text-[13px] break-words [overflow-wrap:anywhere]">
                        {item.title}
                      </span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-md font-medium shrink-0 ${
                          item.isSlaBreach
                            ? "bg-red-50 text-red-700 border border-red-200"
                            : item.isWorkaround
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-300 font-semibold"
                            : item.isPir
                            ? "bg-amber-50 text-amber-800 border border-amber-300 font-semibold"
                            : "bg-blue-50 text-blue-700 border border-blue-200"
                        }`}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <time className="text-[12px] text-slate-400 font-normal shrink-0">
                      {item.timestamp}
                    </time>
                  </div>

                  {/* Description */}
                  <p className="text-slate-700 text-xs mt-1 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] [word-break:break-word]">
                    {item.description}
                  </p>

                  {/* State Transition / Field Chips */}
                  {item.transitions.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 min-w-0">
                      {item.transitions.map((t, tIdx) => (
                        <div key={tIdx} className="inline-flex items-center text-xs flex-wrap min-w-0">
                          <span className="text-slate-500 font-medium mr-1.5 shrink-0">
                            {t.field}
                          </span>
                          {t.oldValue && (
                            <>
                              <span className="bg-slate-100 text-slate-800 border border-slate-200 text-[11px] px-2 py-0.5 rounded font-medium break-all">
                                {t.oldValue}
                              </span>
                              <span className="text-slate-400 font-bold mx-1.5 shrink-0">→</span>
                            </>
                          )}
                          <span className="bg-slate-100 text-slate-800 border border-slate-200 text-[11px] px-2 py-0.5 rounded font-medium break-all">
                            {t.newValue}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Attachment Card Pill */}
                  {item.attachment && (
                    <div className="mt-2.5">
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 shadow-2xs">
                        <span className="bg-red-100 text-red-700 text-[10px] font-bold px-1.5 py-0.5 rounded uppercase">
                          {item.attachment.ext}
                        </span>
                        <span className="font-medium text-slate-800 truncate max-w-[200px]">
                          {item.attachment.filename}
                        </span>
                        {item.attachment.filesize && (
                          <span className="text-slate-400 text-[11px]">
                            {item.attachment.filesize}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Actor Attribution */}
                  {item.actor && (
                    <div className="text-[11px] text-slate-400 mt-1 break-words [overflow-wrap:anywhere]">
                      By {item.actor}
                    </div>
                  )}
                </div>
              </div>
            ))}
      </div>
    </div>
  );
}
