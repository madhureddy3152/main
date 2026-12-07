import { useState, useEffect } from "react";

export interface CatalogItemConfig {
  id: string;
  title: string;
  category: string;
  description: string;
  iconName: "Wifi" | "Cpu" | "Laptop" | "KeyRound" | "Shield" | "FileText" | "Globe" | "Package" | "HardDrive" | "ShoppingBag";
  defaultPriority: string;
  slaHours?: number;
  isActive: boolean;
  displayOrder: number;
}

const DEFAULT_CATALOG_ITEMS: CatalogItemConfig[] = [
  {
    id: "vpn-access",
    title: "VPN & Remote Access",
    category: "Network & Security",
    description: "Request corporate GlobalProtect VPN configuration, MFA reset, or home access.",
    iconName: "Wifi",
    defaultPriority: "P4 - Low",
    slaHours: 24,
    isActive: true,
    displayOrder: 1,
  },
  {
    id: "software-request",
    title: "Software License Request",
    category: "Software & Tools",
    description: "Request licenses for Figma, Adobe Creative Cloud, JetBrains IDEs, or Office 365.",
    iconName: "Cpu",
    defaultPriority: "P4 - Low",
    slaHours: 48,
    isActive: true,
    displayOrder: 2,
  },
  {
    id: "hardware-request",
    title: "Hardware & Accessories",
    category: "Devices & Hardware",
    description: "Request a laptop upgrade, dual-monitor setup, mechanical keyboard, or headset.",
    iconName: "Laptop",
    defaultPriority: "P4 - Low",
    slaHours: 72,
    isActive: true,
    displayOrder: 3,
  },
  {
    id: "access-request",
    title: "System Access & Permissions",
    category: "Access & Auth",
    description: "Request access to Git repositories, AWS Cloud environments, Jira, or SAP ERP.",
    iconName: "KeyRound",
    defaultPriority: "P3 - Moderate",
    slaHours: 12,
    isActive: true,
    displayOrder: 4,
  },
];

import { useAuthStore } from "../store/authStore";

export function useServiceCatalog() {
  const user = useAuthStore((s) => s.user);
  const tenantKey = user?.customer_id ? `cust_${user.customer_id}` : (user?.msp_id ? `msp_${user.msp_id}` : "global");
  const storageKey = `itsm_service_catalog_config_${tenantKey}`;

  const [items, setItems] = useState<CatalogItemConfig[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.error("Failed to load catalog from localStorage", e);
    }
    return DEFAULT_CATALOG_ITEMS;
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        setItems(JSON.parse(saved));
      } else {
        setItems(DEFAULT_CATALOG_ITEMS);
      }
    } catch (e) {
      setItems(DEFAULT_CATALOG_ITEMS);
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(items));
    } catch (e) {
      console.error("Failed to save catalog to localStorage", e);
    }
  }, [items, storageKey]);

  const addItem = (newItem: Omit<CatalogItemConfig, "id" | "displayOrder">) => {
    const id = newItem.title.toLowerCase().replace(/[^a-z0-9]/g, "-") + "-" + Date.now().toString().slice(-4);
    const item: CatalogItemConfig = {
      ...newItem,
      id,
      displayOrder: items.length + 1,
    };
    setItems((prev) => [...prev, item]);
    return item;
  };

  const updateItem = (id: string, updates: Partial<CatalogItemConfig>) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
  };

  const deleteItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const toggleItemActive = (id: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, isActive: !item.isActive } : item))
    );
  };

  const resetToDefault = () => {
    setItems(DEFAULT_CATALOG_ITEMS);
  };

  return {
    items,
    addItem,
    updateItem,
    deleteItem,
    toggleItemActive,
    resetToDefault,
  };
}
