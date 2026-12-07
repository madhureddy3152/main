import React from "react";
import { X, Layers, Users, Clock, AlertCircle, ShieldCheck, Activity, Info } from "lucide-react";
import type { AssignmentGroup } from "../../hooks/useAssignmentGroups";

interface Props {
  group: AssignmentGroup | null;
  isOpen: boolean;
  onClose: () => void;
}

export function ViewGroupMembersModal({ group, isOpen, onClose }: Props) {
  if (!isOpen || !group) return null;

  const members = group.members || [];
  const leads = group.team_leads || [];
  const engineers = group.engineers || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg max-w-xl w-full p-6 space-y-5 shadow-2xl border border-slate-200 my-8">
        
        {/* HEADER */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-lg bg-[#1B45A8] text-white shadow-md">
              <Layers className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-extrabold text-slate-900">{group.name}</h2>
                <span className="px-2.5 py-0.5 rounded-lg bg-[#EEF6FD] text-[#1B45A8] font-extrabold text-[10px] border border-[#CFE3F6]">
                  {group.support_level || "Service Desk"}
                </span>
              </div>
              <p className="text-xs text-slate-500">Read-only Support Group Overview & Team Roster</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* READ ONLY WARNING BADGE */}
        <div className="p-3 rounded-lg bg-[#EEF6FD] border border-[#CFE3F6] text-[#1B45A8] text-xs font-bold flex items-center gap-2">
          <Info className="h-4 w-4 text-[#1B45A8] shrink-0" />
          <span>Members are managed from Assignment Groups, not from Customer Configuration. (Read-Only)</span>
        </div>

        {/* GROUP DETAILS SUMMARY GRID */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200 text-xs">
          <div>
            <span className="text-slate-400 font-bold block text-[10px] uppercase">Working Hours</span>
            <span className="font-extrabold text-slate-900">{group.business_hours || "24x7 Coverage"}</span>
          </div>
          <div>
            <span className="text-slate-400 font-bold block text-[10px] uppercase">Current Capacity</span>
            <span className="font-extrabold text-[#1B45A8]">{group.max_active_tickets || 50} incidents/agent</span>
          </div>
          <div>
            <span className="text-slate-400 font-bold block text-[10px] uppercase">Routing Strategy</span>
            <span className="font-extrabold text-slate-900 capitalize">{group.assignment_method || "Round Robin"}</span>
          </div>
          <div>
            <span className="text-slate-400 font-bold block text-[10px] uppercase">Total Members</span>
            <span className="font-extrabold text-emerald-600">{members.length} Active</span>
          </div>
        </div>

        {group.description && (
          <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <span className="font-bold text-slate-900 block mb-0.5">Description:</span>
            {group.description}
          </div>
        )}

        {/* MEMBERS ROSTER LIST */}
        <div className="space-y-3">
          <h3 className="font-extrabold text-slate-900 text-xs flex items-center gap-2 uppercase tracking-wider text-slate-700">
            <Users className="h-4 w-4 text-[#1B45A8]" /> Current Group Members ({members.length})
          </h3>

          {members.length === 0 ? (
            <div className="p-6 text-center text-slate-400 text-xs italic bg-slate-50 rounded-lg border border-slate-200">
              No members configured in this group yet. Members are managed under Assignment Groups administration.
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {members.map((mem) => {
                const u = mem.user;
                if (!u) return null;
                const isLead = mem.member_role?.includes("Lead");
                return (
                  <div
                    key={mem.id || u.id}
                    className="p-3 rounded-lg bg-white border border-slate-200 flex items-center justify-between shadow-2xs hover:bg-slate-50 transition"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg text-xs font-bold ${
                        isLead ? "bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]" : "bg-slate-100 text-slate-800"
                      }`}>
                        {isLead ? "👑" : "👨‍💻"}
                      </div>
                      <div>
                        <div className="font-extrabold text-slate-900 text-xs">{u.full_name || u.email}</div>
                        <div className="text-[10px] text-slate-500">{u.email}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-lg border ${
                        isLead
                          ? "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]"
                          : "bg-slate-50 text-slate-700 border-slate-200"
                      }`}>
                        {mem.member_role || "Engineer"}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 font-bold bg-slate-100 px-2 py-0.5 rounded">
                        READ-ONLY
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[#1B45A8] text-white font-extrabold text-xs hover:bg-[#153784] cursor-pointer shadow-xs"
          >
            Close Details
          </button>
        </div>
      </div>
    </div>
  );
}
