import { apiFetch } from './client';
import type { GitHubImportResponse } from '../types/api';

export async function fetchGitHubProfileData(
  username: string,
): Promise<GitHubImportResponse> {
  const cleaned = username.trim().replace(/^@/, '');
  return apiFetch<GitHubImportResponse>(
    `/api/integrations/github/${encodeURIComponent(cleaned)}`,
    {
      method: 'GET',
      auth: true,
    },
  );
}
