import { useState } from "react";
import { useUsers } from "../hooks/useUsers";
import { Building2, Plus, Search, CheckCircle2, Globe, Users } from "lucide-react";

export function OrganizationsPage() {
  const { data: users, isLoading } = useUsers();
  const [searchQuery, setSearchQuery] = useState("");

  // Dynamically group users by domain / tenant from database
  const domainMap: Record<string, { name: string; domain: string; count: number }> = {};

  users?.forEach((u) => {
    const domain = u.email.split("@")[1] || "itsm.local";
    const domainName = domain.split(".")[0];
    const formattedDomainName = domainName.charAt(0).toUpperCase() + domainName.slice(1);
    const orgName = `${formattedDomainName} Organization (${domain})`;

    if (!domainMap[domain]) {
      domainMap[domain] = { name: orgName, domain, count: 0 };
    }
    domainMap[domain].count += 1;
  });

  const orgList = Object.values(domainMap);

  const filteredOrgs = orgList.filter((o) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (o.name && o.name.toLowerCase().includes(q)) ||
      (o.domain && o.domain.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            Tenant Organizations Administration
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1 font-medium">
            Real-time multi-tenant organization statistics dynamically calculated from PostgreSQL database users.
          </p>
        </div>

        <button
          onClick={() => alert("Organization provisioner active.")}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-brand-500 transition"
        >
          <Plus className="h-4 w-4" /> Add Tenant Organization
        </button>
      </div>

      <div className="flex items-center justify-between">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search organization or domain..."
            className="w-full rounded-lg border border-gray-300 pl-9 pr-3 py-2 text-xs focus:border-brand-500 focus:ring-brand-500 shadow-sm"
          />
        </div>
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="p-12 text-center text-sm text-gray-500">Loading tenant organizations from database...</div>
      ) : filteredOrgs.length === 0 ? (
        <div className="p-12 text-center text-sm text-gray-500 bg-white rounded-lg border border-gray-200">
          No tenant organizations found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {filteredOrgs.map((org) => (
            <div key={org.domain} className="bg-white rounded-lg p-6 shadow-sm border border-gray-200 space-y-4 hover:border-brand-300 transition">
              <div className="flex items-center justify-between">
                <Building2 className="h-6 w-6 text-brand-600 shrink-0" />
                <span className="inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-bold bg-green-50 text-green-700 border border-green-200">
                  <CheckCircle2 className="h-3 w-3" /> Active Tenant
                </span>
              </div>

              <div>
                <h3 className="font-bold text-gray-900 text-base">{org.name}</h3>
                <p className="text-xs text-gray-500 flex items-center gap-1 mt-1">
                  <Globe className="h-3.5 w-3.5" /> Domain: {org.domain}
                </p>
              </div>

              <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-xs">
                <span className="text-gray-500 flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" /> Provisioned Users:
                </span>
                <span className="font-bold text-brand-700 bg-brand-50 px-2.5 py-0.5 rounded-md">
                  {org.count} Active User{org.count > 1 ? "s" : ""}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
