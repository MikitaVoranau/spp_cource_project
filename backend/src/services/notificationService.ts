import { prisma } from '../db/prisma';
import { NotificationDTO, NotificationType } from '../types/dto';
import { AppError } from '../utils/AppError';
import { toNotificationDTO } from '../utils/mappers';
import { notificationHub } from '../ws/notificationHub';

export interface CreateNotificationInput {
  userId: string;
  resumeId: string | null;
  type: NotificationType;
  message: string;
}

export async function createAndBroadcastNotification(
  input: CreateNotificationInput
): Promise<NotificationDTO> {
  const created = await prisma.notification.create({
    data: {
      userId: input.userId,
      resumeId: input.resumeId,
      type: input.type,
      message: input.message,
    },
  });

  const dto = toNotificationDTO(created);
  notificationHub.sendNotification(input.userId, dto);
  return dto;
}

export async function listNotifications(
  userId: string,
  options: { limit: number; unreadOnly: boolean }
): Promise<{ notifications: NotificationDTO[]; unreadCount: number }> {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: {
        userId,
        ...(options.unreadOnly ? { isRead: false } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: options.limit,
    }),
    prisma.notification.count({
      where: {
        userId,
        isRead: false,
      },
    }),
  ]);

  return {
    notifications: rows.map(toNotificationDTO),
    unreadCount,
  };
}

export async function markNotificationRead(
  notificationId: string,
  userId: string
): Promise<NotificationDTO> {
  const existing = await prisma.notification.findUnique({
    where: { id: notificationId },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Notification not found');
  }

  if (existing.userId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied');
  }

  if (existing.isRead) {
    return toNotificationDTO(existing);
  }

  const updated = await prisma.notification.update({
    where: { id: notificationId },
    data: { isRead: true },
  });

  return toNotificationDTO(updated);
}

export async function markAllNotificationsRead(
  userId: string
): Promise<{ updatedCount: number }> {
  const result = await prisma.notification.updateMany({
    where: {
      userId,
      isRead: false,
    },
    data: { isRead: true },
  });

  return { updatedCount: result.count };
}
