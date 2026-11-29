import { z } from 'zod';
import { emptyToUndefined, optionalNullableDateString } from './common';

export const contactsSchema = z.object({
  email: emptyToUndefined(
    z.string().email('Invalid contact email address').max(255)
  ),
  phone: emptyToUndefined(z.string().max(60)),
  location: emptyToUndefined(z.string().max(120)),
  website: emptyToUndefined(z.string().max(500)),
  github: emptyToUndefined(z.string().max(500)),
  linkedin: emptyToUndefined(z.string().max(500)),
  telegram: emptyToUndefined(z.string().max(120)),
});

export const experienceItemSchema = z.object({
  id: emptyToUndefined(z.string().max(100)),
  company: z.string().trim().min(1, 'Company is required').max(200),
  position: z.string().trim().min(1, 'Position is required').max(200),
  startDate: z.string().trim().min(1, 'Start date is required').max(60),
  endDate: optionalNullableDateString,
  current: z.boolean().optional(),
  description: emptyToUndefined(z.string().max(3000)),
});

export const educationItemSchema = z.object({
  id: emptyToUndefined(z.string().max(100)),
  institution: z.string().trim().min(1, 'Institution is required').max(200),
  degree: z.string().trim().min(1, 'Degree is required').max(200),
  fieldOfStudy: emptyToUndefined(z.string().max(200)),
  startDate: z.string().trim().min(1, 'Start date is required').max(60),
  endDate: optionalNullableDateString,
  description: emptyToUndefined(z.string().max(3000)),
});

export const projectItemSchema = z.object({
  id: emptyToUndefined(z.string().max(100)),
  name: z.string().trim().min(1, 'Project name is required').max(200),
  description: emptyToUndefined(z.string().max(3000)),
  url: emptyToUndefined(z.string().max(500)),
  technologies: z.preprocess(
    (val) => {
      if (!Array.isArray(val)) return val;
      return val
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
    },
    z.array(z.string().max(60)).max(30).optional()
  ),
  stars: z.number().int().min(0).optional(),
});

// Base field schemas WITHOUT .default() so PUT partial updates never overwrite omitted keys.
const resumeBaseFields = {
  title: z.string().trim().min(1, 'Title is required').max(200),
  fullName: z.string().trim().min(1, 'Full name is required').max(200),
  position: z.string().trim().min(1, 'Position is required').max(200),
  summary: z.string().max(5000),
  contacts: contactsSchema,
  skills: z.array(z.string().trim().min(1).max(60)).max(50),
  experience: z.array(experienceItemSchema).max(50),
  education: z.array(educationItemSchema).max(50),
  projects: z.array(projectItemSchema).max(50),
  isPublic: z.boolean(),
};

export const createResumeSchema = z.object({
  title: resumeBaseFields.title,
  fullName: resumeBaseFields.fullName,
  position: resumeBaseFields.position,
  summary: resumeBaseFields.summary.optional().default(''),
  contacts: resumeBaseFields.contacts.optional().default({}),
  skills: resumeBaseFields.skills.optional().default([]),
  experience: resumeBaseFields.experience.optional().default([]),
  education: resumeBaseFields.education.optional().default([]),
  projects: resumeBaseFields.projects.optional().default([]),
  isPublic: resumeBaseFields.isPublic.optional().default(false),
});

export const updateResumeSchema = z.object({
  title: resumeBaseFields.title.optional(),
  fullName: resumeBaseFields.fullName.optional(),
  position: resumeBaseFields.position.optional(),
  summary: resumeBaseFields.summary.optional(),
  contacts: resumeBaseFields.contacts.optional(),
  skills: resumeBaseFields.skills.optional(),
  experience: resumeBaseFields.experience.optional(),
  education: resumeBaseFields.education.optional(),
  projects: resumeBaseFields.projects.optional(),
  isPublic: resumeBaseFields.isPublic.optional(),
});

export const listResumesQuerySchema = z.object({
  search: emptyToUndefined(z.string().trim().max(200)),
  sortBy: z
    .enum(['updatedAt', 'createdAt', 'title', 'fullName'])
    .optional()
    .default('updatedAt'),
  order: z.enum(['asc', 'desc']).optional().default('desc'),
});
