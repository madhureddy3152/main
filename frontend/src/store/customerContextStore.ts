import { create } from "zustand";
import { queryClient } from "../lib/queryClient";

interface CustomerContextState {
  selectedCustomerId: string; // "all" or specific customer UUID
  selectedCustomerName: string;
  setSelectedCustomerId: (id: string, name?: string) => void;
  /** Reset to default — called on logout to prevent cross-session leakage */
  reset: () => void;
}

export const useCustomerContextStore = create<CustomerContextState>((set) => ({
  selectedCustomerId: "all",
  selectedCustomerName: "All Customers",
  setSelectedCustomerId: (id: string, name: string = "All Customers") => {
    try {
      queryClient.clear();
    } catch {}
    set({ selectedCustomerId: id, selectedCustomerName: name });
  },
  reset: () => {
    try {
      queryClient.clear();
    } catch {}
    set({ selectedCustomerId: "all", selectedCustomerName: "All Customers" });
  },
}));
