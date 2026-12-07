import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface SubCategory {
  id: string;
  category_id: string;
  name: string;
  code?: string;
  description?: string;
  is_active: boolean;
  display_order: number;
}

export interface Category {
  id: string;
  name: string;
  code?: string;
  description?: string;
  is_active: boolean;
  display_order: number;
  subcategories: SubCategory[];
}

export interface PaginatedCategories {
  items: Category[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export function useCategories(includeInactive = false) {
  const user = useAuthStore((s) => s.user);
  return useQuery<Category[]>({
    queryKey: ["categories", user?.id, user?.msp_id, user?.customer_id, includeInactive],
    queryFn: async () => {
      const res = await api.get(`/categories?include_inactive=${includeInactive}`);
      if (Array.isArray(res.data)) return res.data;
      if (Array.isArray((res.data as any)?.items)) return (res.data as any).items;
      return [];
    },
  });
}

export function usePaginatedCategories({
  page = 1,
  pageSize = 10,
  search = "",
  includeInactive = true,
}: {
  page?: number;
  pageSize?: number;
  search?: string;
  includeInactive?: boolean;
}) {
  const user = useAuthStore((s) => s.user);
  return useQuery<PaginatedCategories>({
    queryKey: ["categories-paginated", user?.id, user?.msp_id, user?.customer_id, page, pageSize, search, includeInactive],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
        include_inactive: String(includeInactive),
      });
      if (search.trim()) {
        params.append("search", search.trim());
      }
      const res = await api.get(`/categories?${params.toString()}`);
      return res.data;
    },
  });
}

export function useSubCategories(categoryId?: string, includeInactive = false) {
  const user = useAuthStore((s) => s.user);
  return useQuery<SubCategory[]>({
    queryKey: ["subcategories", user?.id, user?.msp_id, user?.customer_id, categoryId, includeInactive],
    queryFn: async () => {
      if (!categoryId) return [];
      const res = await api.get(`/categories/${categoryId}/subcategories?include_inactive=${includeInactive}`);
      return res.data;
    },
    enabled: !!categoryId,
  });
}

export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<Category>) => {
      const res = await api.post("/categories", data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["categories-paginated"] });
    },
  });
}

export function useUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Category> }) => {
      const res = await api.put(`/categories/${id}`, updates);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["categories-paginated"] });
    },
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/categories/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["categories-paginated"] });
    },
  });
}

export function useCreateSubCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ categoryId, data }: { categoryId: string; data: Partial<SubCategory> }) => {
      const res = await api.post(`/categories/${categoryId}/subcategories`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["subcategories"] });
    },
  });
}

export function useUpdateSubCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ subcategoryId, updates }: { subcategoryId: string; updates: Partial<SubCategory> }) => {
      const res = await api.put(`/categories/subcategories/${subcategoryId}`, updates);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["subcategories"] });
    },
  });
}

export function useDeleteSubCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (subcategoryId: string) => {
      await api.delete(`/categories/subcategories/${subcategoryId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["subcategories"] });
    },
  });
}
