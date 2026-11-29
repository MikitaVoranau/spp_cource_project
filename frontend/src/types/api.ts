export interface UserDTO {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export interface ContactsData {
  email?: string;
  phone?: string;
  location?: string;
  website?: string;
  github?: string;
  linkedin?: string;
  telegram?: string;
}

export interface ExperienceItem {
  id?: string;
  company: string;
  position: string;
  startDate: string;
  endDate?: string | null;
  current?: boolean;
  description?: string;
}

export interface EducationItem {
  id?: string;
  institution: string;
  degree: string;
  fieldOfStudy?: string;
  startDate: string;
  endDate?: string | null;
  description?: string;
}

export interface ProjectItem {
  id?: string;
  name: string;
  description?: string;
  url?: string;
  technologies?: string[];
  stars?: number;
}

export interface ResumeDTO {
  id: string;
  userId: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface ResumePayload {
  title: string;
  fullName: string;
  position: string;
  summary?: string;
  contacts?: ContactsData;
  skills?: string[];
  experience?: ExperienceItem[];
  education?: EducationItem[];
  projects?: ProjectItem[];
  isPublic?: boolean;
}

export type ResumeSortBy = 'updatedAt' | 'createdAt' | 'title' | 'fullName';
export type SortOrder = 'asc' | 'desc';

export type NotificationType = 'CREATE' | 'UPDATE' | 'EXPORT_PDF' | 'DELETE';

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  resumeId: string | null;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface WebSocketNotificationMessage {
  event: 'notification';
  data: NotificationDTO;
}

export interface GitHubImportResponse {
  profile: {
    username: string;
    fullName: string | null;
    bio: string | null;
    avatarUrl: string;
    location: string | null;
    blog: string | null;
    profileUrl: string;
  };
  skills: string[];
  projects: ProjectItem[];
}

export interface ApiErrorDetail {
  field: string;
  message: string;
}

export interface ApiErrorResponse {
  error: string;
  code: string;
  details?: ApiErrorDetail[];
}

export interface AuthResponse {
  token: string;
  user: UserDTO;
}
