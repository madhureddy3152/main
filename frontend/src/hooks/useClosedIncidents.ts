import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";
import type { PaginatedResponse, Incident } from "./useIncidents";

export interface ClosedIncidentsParams {
  page?: number;
  page_size?: number;
  search?: string;
  group_id?: string;
  engineer_id?: string;
  category?: string;
  priority?: string;
  sla_status?: string;
  date_range?: string;
  closed_date?: string;
  customer_id?: string;
}

export function useClosedIncidents(params: ClosedIncidentsParams = {}) {
  const user = useAuthStore((s) => s.user);
  return useQuery<PaginatedResponse<Incident>>({
    queryKey: ["closed-incidents", user?.id, user?.msp_id, user?.customer_id, params],
    queryFn: async () => {
      const { data } = await api.get("/closed-incidents", { params });
      return data;
    },
    staleTime: 15000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
}

export function useReopenIncident() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ ticketId, reason }: { ticketId: string; reason?: string }) => {
      const { data } = await api.post(`/closed-incidents/${ticketId}/reopen`, null, {
        params: { reopen_reason: reason },
      });
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["closed-incidents"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      queryClient.invalidateQueries({ queryKey: ["incident", data.id] });
    },
  });
}

export async function exportClosedIncidentsCSV(params: ClosedIncidentsParams = {}) {
  try {
    const response = await api.get("/closed-incidents/export", {
      params,
      responseType: "blob",
    });

    const blob = new Blob([response.data], { type: "text/csv;charset=utf-8;" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;

    const contentDisposition = response.headers["content-disposition"];
    let filename = `Closed_Incidents_Report_${new Date().toISOString().slice(0, 10)}.csv`;
    if (contentDisposition) {
      const match = contentDisposition.match(/filename=(?:"([^"]+)"|([^;]+))/);
      if (match) filename = match[1] || match[2];
    }

    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  } catch (error) {
    console.error("Export CSV failed:", error);
    alert("Failed to export CSV report. Please try again.");
  }
}
