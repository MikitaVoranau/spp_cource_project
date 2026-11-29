import type { ApiErrorDetail, ApiErrorResponse } from '../types/api';

const TOKEN_STORAGE_KEY = 'resume_builder_token';

const RAW_API_URL = import.meta.env.VITE_API_URL ?? '';
export const API_BASE_URL = RAW_API_URL.replace(/\/+$/, '');

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];

  constructor(
    status: number,
    message: string,
    code = 'API_ERROR',
    details?: ApiErrorDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function buildWsUrl(token: string): string {
  const encodedToken = encodeURIComponent(token);
  const rawWsUrl = (import.meta.env.VITE_WS_URL ?? '').trim().replace(/\/+$/, '');
  if (rawWsUrl) {
    if (rawWsUrl.endsWith('/ws')) {
      return `${rawWsUrl}/notifications/${encodedToken}`;
    }
    return `${rawWsUrl}/ws/notifications/${encodedToken}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${window.location.host}/ws/notifications/${encodedToken}`;
}

interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  auth?: boolean;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { body, auth = true, headers: customHeaders, ...rest } = options;

  const headers = new Headers(customHeaders);
  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (auth) {
    const token = getStoredToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let errorData: Partial<ApiErrorResponse> | null = null;
    try {
      errorData = (await response.json()) as Partial<ApiErrorResponse>;
    } catch {
      errorData = null;
    }

    const message =
      errorData?.error ||
      `Ошибка запроса (${response.status} ${response.statusText})`;
    const code = errorData?.code || 'HTTP_ERROR';
    throw new ApiError(response.status, message, code, errorData?.details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function downloadResumePdf(
  resumeId: string,
  title?: string,
): Promise<void> {
  const headers = new Headers();
  const token = getStoredToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(
    `${API_BASE_URL}/api/resumes/${encodeURIComponent(resumeId)}/export-pdf`,
    {
      method: 'GET',
      headers,
    },
  );

  if (!response.ok) {
    let errorData: Partial<ApiErrorResponse> | null = null;
    try {
      errorData = (await response.json()) as Partial<ApiErrorResponse>;
    } catch {
      errorData = null;
    }
    throw new ApiError(
      response.status,
      errorData?.error || 'Не удалось экспортировать PDF',
      errorData?.code || 'PDF_EXPORT_ERROR',
      errorData?.details,
    );
  }

  const blob = await response.blob();
  const safeBaseName = title
    ? title
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '_')
        .slice(0, 60)
    : '';
  const filename = safeBaseName ? `${safeBaseName}.pdf` : `resume-${resumeId}.pdf`;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}
