import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma';
import {
  ContactsData,
  EducationItem,
  ExperienceItem,
  ProjectItem,
  ResumeDTO,
} from '../types/dto';
import { AppError } from '../utils/AppError';
import { toResumeDTO } from '../utils/mappers';
import { createAndBroadcastNotification } from './notificationService';

export interface ListResumesOptions {
  search?: string;
  sortBy: 'updatedAt' | 'createdAt' | 'title' | 'fullName';
  order: 'asc' | 'desc';
}

export interface CreateResumeInput {
  title: string;
  fullName: string;
  position: string;
  summary: string;
  contacts: ContactsData;
  skills: string[];
  experience: ExperienceItem[];
  education: EducationItem[];
  projects: ProjectItem[];
  isPublic: boolean;
}

export type UpdateResumeInput = Partial<CreateResumeInput>;

export async function listResumes(
  userId: string,
  options: ListResumesOptions
): Promise<{ resumes: ResumeDTO[]; total: number }> {
  const rows = await prisma.resume.findMany({
    where: { userId },
    orderBy: {
      [options.sortBy]: options.order,
    },
  });

  let dtos = rows.map(toResumeDTO);

  if (options.search) {
    const q = options.search.toLowerCase();
    dtos = dtos.filter(
      (resume) =>
        resume.title.toLowerCase().includes(q) ||
        resume.fullName.toLowerCase().includes(q) ||
        resume.position.toLowerCase().includes(q) ||
        resume.summary.toLowerCase().includes(q) ||
        resume.skills.some((skill) => skill.toLowerCase().includes(q))
    );
  }

  return {
    resumes: dtos,
    total: dtos.length,
  };
}

export async function createResume(
  userId: string,
  input: CreateResumeInput
): Promise<ResumeDTO> {
  const created = await prisma.resume.create({
    data: {
      userId,
      title: input.title,
      fullName: input.fullName,
      position: input.position,
      summary: input.summary,
      contacts: input.contacts as unknown as Prisma.InputJsonValue,
      skills: input.skills,
      experience: input.experience as unknown as Prisma.InputJsonValue,
      education: input.education as unknown as Prisma.InputJsonValue,
      projects: input.projects as unknown as Prisma.InputJsonValue,
      isPublic: input.isPublic,
    },
  });

  const dto = toResumeDTO(created);

  await createAndBroadcastNotification({
    userId,
    resumeId: dto.id,
    type: 'CREATE',
    message: `Создано резюме «${dto.title}»`,
  });

  return dto;
}

export async function getResumeById(
  resumeId: string,
  viewerUserId?: string
): Promise<ResumeDTO> {
  const resume = await prisma.resume.findUnique({
    where: { id: resumeId },
  });

  if (!resume) {
    throw new AppError(404, 'NOT_FOUND', 'Resume not found');
  }

  if (resume.isPublic) {
    return toResumeDTO(resume);
  }

  if (!viewerUserId) {
    throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
  }

  if (resume.userId !== viewerUserId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied');
  }

  return toResumeDTO(resume);
}

export async function getPublicResumeById(resumeId: string): Promise<ResumeDTO> {
  const resume = await prisma.resume.findUnique({
    where: { id: resumeId },
  });

  if (!resume || !resume.isPublic) {
    throw new AppError(404, 'NOT_FOUND', 'Resume not found');
  }

  return toResumeDTO(resume);
}

export async function updateResume(
  resumeId: string,
  userId: string,
  input: UpdateResumeInput
): Promise<ResumeDTO> {
  const existing = await prisma.resume.findUnique({
    where: { id: resumeId },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Resume not found');
  }

  if (existing.userId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied');
  }

  const data: Prisma.ResumeUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.fullName !== undefined) data.fullName = input.fullName;
  if (input.position !== undefined) data.position = input.position;
  if (input.summary !== undefined) data.summary = input.summary;
  if (input.contacts !== undefined) {
    data.contacts = input.contacts as unknown as Prisma.InputJsonValue;
  }
  if (input.skills !== undefined) data.skills = input.skills;
  if (input.experience !== undefined) {
    data.experience = input.experience as unknown as Prisma.InputJsonValue;
  }
  if (input.education !== undefined) {
    data.education = input.education as unknown as Prisma.InputJsonValue;
  }
  if (input.projects !== undefined) {
    data.projects = input.projects as unknown as Prisma.InputJsonValue;
  }
  if (input.isPublic !== undefined) data.isPublic = input.isPublic;

  const updated = await prisma.resume.update({
    where: { id: resumeId },
    data,
  });

  const dto = toResumeDTO(updated);

  await createAndBroadcastNotification({
    userId,
    resumeId: dto.id,
    type: 'UPDATE',
    message: `Резюме «${dto.title}» обновлено`,
  });

  return dto;
}

export async function deleteResume(
  resumeId: string,
  userId: string
): Promise<{ id: string }> {
  const existing = await prisma.resume.findUnique({
    where: { id: resumeId },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Resume not found');
  }

  if (existing.userId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Access denied');
  }

  const deletedTitle = existing.title;

  await prisma.resume.delete({
    where: { id: resumeId },
  });

  await createAndBroadcastNotification({
    userId,
    resumeId: null,
    type: 'DELETE',
    message: `Резюме «${deletedTitle}» удалено`,
  });

  return { id: resumeId };
}
