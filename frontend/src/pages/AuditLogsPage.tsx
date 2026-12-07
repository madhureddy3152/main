import { useState } from "react";
import { useAuditLogs } from "../hooks/useAuditLogs";
import { FileSpreadsheet, Search, Activity } from "lucide-react";
import { formatIST } from "../utils/dateUtils";
import { PaginationControl } from "../components/PaginationControl";

export function AuditLogsPage() {
  const { data: logs, isLoading } = useAuditLogs();
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filteredLogs = logs?.filter((log) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (log.action && log.action.toLowerCase().includes(q)) ||
      (log.entity_type && log.entity_type.toLowerCase().includes(q)) ||
      (log.actor_email && log.actor_email.toLowerCase().includes(q)) ||
      (log.details && log.details.toLowerCase().includes(q))
    );
  }) || [];

  const totalCount = filteredLogs.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const paginatedLogs = filteredLogs.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            Security & System Audit Logs ({totalCount})
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1">
            Immutable log trail of administrative actions, queue assignment updates, role changes, and security events.
          </p>
        </div>

        <div className="relative w-72">
          <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search action, actor, or details..."
            className="w-full rounded-lg border border-gray-300 pl-9 pr-3 py-2 text-xs focus:border-brand-500 focus:ring-brand-500 shadow-sm"
          />
        </div>
      </div>

      {/* Audit Logs Table */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50/50">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-600">
            Recorded Audit Trail ({totalCount})
          </span>
        </div>

        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50 text-[13px] font-bold uppercase text-gray-500">
            <tr>
              <th className="px-6 py-3.5 text-left">Timestamp</th>
              <th className="px-6 py-3.5 text-left">Action</th>
              <th className="px-6 py-3.5 text-left">Entity</th>
              <th className="px-6 py-3.5 text-left">Actor</th>
              <th className="px-6 py-3.5 text-left">Details</th>
              <th className="px-6 py-3.5 text-right">IP Address</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 text-sm">
            {isLoading ? (
              <tr><td colSpan={6} className="p-8 text-center text-gray-500">Loading audit trail...</td></tr>
            ) : paginatedLogs.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-gray-500">No audit logs matching query.</td></tr>
            ) : (
              paginatedLogs.map((log) => (
                <tr key={log.id} className="hover:bg-gray-50 transition">
                  <td className="px-6 py-4 text-xs font-mono text-gray-500">
                    {formatIST(log.created_at)}
                  </td>
                  <td className="px-6 py-4 font-bold text-gray-900 text-xs">
                    <span className="inline-flex items-center gap-1.5 bg-brand-50 text-brand-700 px-2.5 py-1 rounded-md border border-brand-200">
                      <Activity className="h-3 w-3" />
                      {log.action}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-xs font-semibold text-gray-600">
                    {log.entity_type}
                  </td>
                  <td className="px-6 py-4 text-xs font-medium text-gray-900">
                    {log.actor_email || "System / Automated"}
                  </td>
                  <td className="px-6 py-4 text-xs text-gray-600 max-w-xs truncate">
                    {log.details || "N/A"}
                  </td>
                  <td className="px-6 py-4 text-right text-xs font-mono text-gray-400">
                    {log.ip_address || "N/A"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Pagination Control Footer */}
        <div className="border-t border-gray-200 bg-gray-50/50 px-4 py-2">
          <PaginationControl
            currentPage={page}
            totalPages={totalPages}
            pageSize={pageSize}
            totalCount={totalCount}
            onPageChange={(p) => setPage(p)}
            onPageSizeChange={(sz) => {
              setPageSize(sz);
              setPage(1);
            }}
            itemLabel="logs"
          />
        </div>
      </div>
    </div>
  );
}
