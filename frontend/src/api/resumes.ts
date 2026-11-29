import { apiFetch } from './client';
import type {
  ResumeDTO,
  ResumePayload,
  ResumeSortBy,
  SortOrder,
} from '../types/api';
import { sanitizeResumePayload } from '../utils/sanitize';

export interface ListResumesParams {
  search?: string;
  sortBy?: ResumeSortBy;
  order?: SortOrder;
}

export interface ListResumesResponse {
  resumes: ResumeDTO[];
  total: number;
}

export async function listResumes(
  params: ListResumesParams = {},
): Promise<ListResumesResponse> {
  const query = new URLSearchParams();
  if (params.search && params.search.trim()) {
    query.set('search', params.search.trim());
  }
  if (params.sortBy) {
    query.set('sortBy', params.sortBy);
  }
  if (params.order) {
    query.set('order', params.order);
  }

  const qs = query.toString();
  return apiFetch<ListResumesResponse>(`/api/resumes${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    auth: true,
  });
}

export async function getResumeById(id: string): Promise<{ resume: ResumeDTO }> {
  return apiFetch<{ resume: ResumeDTO }>(
    `/api/resumes/${encodeURIComponent(id)}`,
    {
      method: 'GET',
      auth: true,
    },
  );
}

export async function getPublicResumeById(
  id: string,
): Promise<{ resume: ResumeDTO }> {
  return apiFetch<{ resume: ResumeDTO }>(
    `/api/public/resumes/${encodeURIComponent(id)}`,
    {
      method: 'GET',
      auth: false,
    },
  );
}

export async function createResume(
  data: ResumePayload,
): Promise<{ resume: ResumeDTO }> {
  return apiFetch<{ resume: ResumeDTO }>('/api/resumes', {
    method: 'POST',
    auth: true,
    body: sanitizeResumePayload(data),
  });
}

export async function updateResume(
  id: string,
  data: ResumePayload,
): Promise<{ resume: ResumeDTO }> {
  return apiFetch<{ resume: ResumeDTO }>(
    `/api/resumes/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      auth: true,
      body: sanitizeResumePayload(data),
    },
  );
}

export async function deleteResume(
  id: string,
): Promise<{ message: string; id: string }> {
  return apiFetch<{ message: string; id: string }>(
    `/api/resumes/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      auth: true,
    },
  );
}
