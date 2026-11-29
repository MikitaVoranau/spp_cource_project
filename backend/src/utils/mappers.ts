import type { Notification, Resume, User } from '@prisma/client';
import {
  ContactsData,
  EducationItem,
  ExperienceItem,
  NotificationDTO,
  NotificationType,
  ProjectItem,
  ResumeDTO,
  UserDTO,
} from '../types/dto';

export function toUserDTO(user: User): UserDTO {
  return {
    id: user.id,
    email: user.email,
    name: user.name ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

function asObject<T extends object>(value: unknown, fallback: T): T {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as T;
  }
  return fallback;
}

function asArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) {
    return value as T[];
  }
  return [];
}

export function toResumeDTO(resume: Resume): ResumeDTO {
  return {
    id: resume.id,
    userId: resume.userId,
    title: resume.title,
    fullName: resume.fullName,
    position: resume.position,
    summary: resume.summary,
    contacts: asObject<ContactsData>(resume.contacts, {}),
    skills: Array.isArray(resume.skills) ? resume.skills : [],
    experience: asArray<ExperienceItem>(resume.experience),
    education: asArray<EducationItem>(resume.education),
    projects: asArray<ProjectItem>(resume.projects),
    isPublic: resume.isPublic,
    createdAt: resume.createdAt.toISOString(),
    updatedAt: resume.updatedAt.toISOString(),
  };
}

export function toNotificationDTO(notification: Notification): NotificationDTO {
  return {
    id: notification.id,
    type: notification.type as NotificationType,
    resumeId: notification.resumeId ?? null,
    message: notification.message,
    isRead: notification.isRead,
    createdAt: notification.createdAt.toISOString(),
  };
}
