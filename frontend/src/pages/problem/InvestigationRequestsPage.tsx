import React from "react";
import { ProblemInvestigationRequestsView } from "../../components/problem/ProblemInvestigationRequestsView";
import { FileSearch } from "lucide-react";

export function InvestigationRequestsPage() {
  return (
    <div className="space-y-4 max-w-[1600px] mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-50 text-[#1F6FEB] rounded-lg">
              <FileSearch className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-[#111827] tracking-tight">
                PIR Requests (Post Incident Review)
              </h1>
              <p className="text-xs text-[#64748B] mt-0.5">
                Exclusively for Post Incident Review (PIR) requests raised by Incident Agents on incidents. Review incident impact, diagnostic evidence, and justification to approve into formal problem investigations, link to existing problems, or reject back to the incident agent.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Request Queue */}
      <ProblemInvestigationRequestsView />
    </div>
  );
}

export default InvestigationRequestsPage;

