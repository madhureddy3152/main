import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export interface KnowledgeArticle {
  id: string;
  title: string;
  category: string;
  content: string;
  is_published: boolean;
  views: number;
  helpful_count: number;
  unhelpful_count: number;
  created_at: string;
  updated_at: string;
  author_id?: string;
}

import { useAuthStore } from "../store/authStore";

export const useKnowledgeArticles = (query?: string, category?: string) => {
  const user = useAuthStore((s) => s.user);
  const cleanQuery = query ? query.trim() : undefined;
  return useQuery({
    queryKey: ["knowledge-articles", user?.id, user?.msp_id, user?.customer_id, cleanQuery, category],
    queryFn: async () => {
      const { data } = await api.get<KnowledgeArticle[]>("/knowledge", {
        params: { query: cleanQuery, category },
      });
      return data;
    },
  });
};

export const useKnowledgeArticle = (id: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["knowledge-article", user?.id, user?.msp_id, user?.customer_id, id],
    queryFn: async () => {
      const { data } = await api.get<KnowledgeArticle>(`/knowledge/${id}`);
      return data;
    },
    enabled: !!id,
  });
};

export const useCreateKnowledgeArticle = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (newArticle: Partial<KnowledgeArticle>) => {
      const { data } = await api.post<KnowledgeArticle>("/knowledge", newArticle);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["knowledge-articles"] });
    },
  });
};

export const useRateKnowledgeArticle = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, helpful }: { id: string; helpful: boolean }) => {
      const { data } = await api.post<KnowledgeArticle>(`/knowledge/${id}/rate`, null, {
        params: { helpful },
      });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["knowledge-articles"] });
    },
  });
};

export const useUpdateKnowledgeArticle = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<KnowledgeArticle> }) => {
      const { data } = await api.put<KnowledgeArticle>(`/knowledge/${id}`, updates);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["knowledge-articles"] });
      queryClient.invalidateQueries({ queryKey: ["knowledge-article"] });
    },
  });
};

export const useDeleteKnowledgeArticle = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/knowledge/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["knowledge-articles"] });
      queryClient.invalidateQueries({ queryKey: ["knowledge-article"] });
    },
  });
};
