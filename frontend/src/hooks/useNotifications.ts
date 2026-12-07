import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export interface InAppNotification {
  id: string;
  title: string;
  message: string;
  ticket_id?: string;
  ticket_number?: string;
  notification_type?: string;
  is_read: boolean;
  created_at: string;
}

export const useNotifications = (params?: { unread_only?: boolean }) => {
  return useQuery({
    queryKey: ["notifications", params?.unread_only],
    queryFn: async () => {
      const url = params?.unread_only ? "/notifications/?unread_only=true" : "/notifications/";
      const { data } = await api.get<InAppNotification[]>(url);
      return data;
    },
    staleTime: 5000,
    refetchInterval: 10000, // refresh every 10s so new notifications appear promptly
    refetchOnWindowFocus: true,
  });
};

export const useMarkNotificationRead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post(`/notifications/${id}/read`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};

export const useMarkAllNotificationsRead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post("/notifications/read-all");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};

export const useClearAllNotifications = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post("/notifications/clear-all");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};

export interface NotificationPreferences {
  email_notifications_enabled: boolean;
  in_app_notifications_enabled: boolean;
  notification_mode: "all" | "email_only" | "in_app_only" | "none";
}

export const useNotificationPreferences = () => {
  return useQuery({
    queryKey: ["notificationPreferences"],
    queryFn: async () => {
      const { data } = await api.get<NotificationPreferences>("/notifications/preferences");
      return data;
    },
  });
};

export const useUpdateNotificationPreferences = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<NotificationPreferences>) => {
      const { data } = await api.put<NotificationPreferences>("/notifications/preferences", payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notificationPreferences"] });
    },
  });
};

export interface NotificationMatrixItem {
  id: string;
  role: "requester" | "agent" | "manager" | "admin";
  event_type: string;
  email_enabled: boolean;
  in_app_enabled: boolean;
  is_mandatory: boolean;
}

export const useNotificationMatrix = () => {
  return useQuery({
    queryKey: ["notificationMatrix"],
    queryFn: async () => {
      const { data } = await api.get<NotificationMatrixItem[]>("/notifications/matrix");
      return data;
    },
  });
};

export const useUpdateNotificationMatrix = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Array<Omit<NotificationMatrixItem, "id" | "is_mandatory">>) => {
      const { data } = await api.put<NotificationMatrixItem[]>("/notifications/matrix", payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notificationMatrix"] });
    },
  });
};

