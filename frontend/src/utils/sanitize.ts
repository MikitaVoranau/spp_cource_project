import type {
  ContactsData,
  EducationItem,
  ExperienceItem,
  ProjectItem,
  ResumePayload,
} from '../types/api';

function trimOrUndefined(value?: string | null): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function sanitizeContacts(contacts?: ContactsData): ContactsData {
  if (!contacts) return {};
  const result: ContactsData = {};
  const fields: (keyof ContactsData)[] = [
    'email',
    'phone',
    'location',
    'website',
    'github',
    'linkedin',
    'telegram',
  ];
  for (const key of fields) {
    const cleaned = trimOrUndefined(contacts[key]);
    if (cleaned !== undefined) {
      result[key] = cleaned;
    }
  }
  return result;
}

export function sanitizeExperience(items: ExperienceItem[]): ExperienceItem[] {
  return items.map((item) => {
    const cleaned: ExperienceItem = {
      company: item.company.trim(),
      position: item.position.trim(),
      startDate: item.startDate.trim(),
      current: Boolean(item.current),
    };
    const id = trimOrUndefined(item.id);
    if (id !== undefined) cleaned.id = id;

    if (cleaned.current) {
      cleaned.endDate = null;
    } else {
      const endDate = trimOrUndefined(item.endDate);
      if (endDate !== undefined) cleaned.endDate = endDate;
    }

    const description = trimOrUndefined(item.description);
    if (description !== undefined) cleaned.description = description;

    return cleaned;
  });
}

export function sanitizeEducation(items: EducationItem[]): EducationItem[] {
  return items.map((item) => {
    const cleaned: EducationItem = {
      institution: item.institution.trim(),
      degree: item.degree.trim(),
      startDate: item.startDate.trim(),
    };
    const id = trimOrUndefined(item.id);
    if (id !== undefined) cleaned.id = id;

    const fieldOfStudy = trimOrUndefined(item.fieldOfStudy);
    if (fieldOfStudy !== undefined) cleaned.fieldOfStudy = fieldOfStudy;

    const endDate = trimOrUndefined(item.endDate);
    if (endDate !== undefined) cleaned.endDate = endDate;

    const description = trimOrUndefined(item.description);
    if (description !== undefined) cleaned.description = description;

    return cleaned;
  });
}

export function sanitizeProjects(items: ProjectItem[]): ProjectItem[] {
  return items.map((item) => {
    const cleaned: ProjectItem = {
      name: item.name.trim(),
    };
    const id = trimOrUndefined(item.id);
    if (id !== undefined) cleaned.id = id;

    const description = trimOrUndefined(item.description);
    if (description !== undefined) cleaned.description = description;

    const url = trimOrUndefined(item.url);
    if (url !== undefined) cleaned.url = url;

    if (Array.isArray(item.technologies)) {
      const techs = item.technologies.map((t) => t.trim()).filter(Boolean);
      if (techs.length > 0) {
        cleaned.technologies = techs;
      }
    }

    if (typeof item.stars === 'number' && !Number.isNaN(item.stars) && item.stars >= 0) {
      cleaned.stars = item.stars;
    }

    return cleaned;
  });
}

export function sanitizeResumePayload(data: ResumePayload): ResumePayload {
  const uniqueSkills: string[] = [];
  const seenSkills = new Set<string>();
  for (const s of data.skills ?? []) {
    const trimmed = s.trim();
    if (trimmed && !seenSkills.has(trimmed.toLowerCase())) {
      seenSkills.add(trimmed.toLowerCase());
      uniqueSkills.push(trimmed);
    }
  }

  return {
    title: data.title.trim(),
    fullName: data.fullName.trim(),
    position: data.position.trim(),
    summary: (data.summary ?? '').trim(),
    contacts: sanitizeContacts(data.contacts),
    skills: uniqueSkills,
    experience: sanitizeExperience(data.experience ?? []),
    education: sanitizeEducation(data.education ?? []),
    projects: sanitizeProjects(data.projects ?? []),
    isPublic: Boolean(data.isPublic),
  };
}

export function formatDateTimeRu(isoString: string): string {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export function formatRelativeTimeRu(isoString: string): string {
  try {
    const diffMs = Date.now() - new Date(isoString).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'только что';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} мин. назад`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours} ч. назад`;
    return formatDateTimeRu(isoString);
  } catch {
    return isoString;
  }
}
