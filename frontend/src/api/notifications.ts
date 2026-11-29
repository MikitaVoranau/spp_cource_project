import { apiFetch } from './client';
import type { NotificationDTO } from '../types/api';

export interface ListNotificationsResponse {
  notifications: NotificationDTO[];
  unreadCount: number;
}

export async function listNotifications(
  limit = 30,
  unreadOnly = false,
): Promise<ListNotificationsResponse> {
  const query = new URLSearchParams({
    limit: String(limit),
    unreadOnly: unreadOnly ? 'true' : 'false',
  });
  return apiFetch<ListNotificationsResponse>(
    `/api/notifications?${query.toString()}`,
    {
      method: 'GET',
      auth: true,
    },
  );
}

export async function markNotificationRead(
  id: string,
): Promise<{ notification: NotificationDTO }> {
  return apiFetch<{ notification: NotificationDTO }>(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    {
      method: 'PATCH',
      auth: true,
    },
  );
}

export async function markAllNotificationsRead(): Promise<{
  updatedCount: number;
}> {
  return apiFetch<{ updatedCount: number }>('/api/notifications/read-all', {
    method: 'PATCH',
    auth: true,
  });
}
