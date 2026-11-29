import { env } from '../config/env';
import { GitHubImportResponse, ProjectItem } from '../types/dto';
import { AppError } from '../utils/AppError';

interface GitHubUserApiResponse {
  login: string;
  name: string | null;
  bio: string | null;
  avatar_url: string;
  location: string | null;
  blog: string | null;
  html_url: string;
}

interface GitHubRepoApiResponse {
  name: string;
  description: string | null;
  html_url: string;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  fork: boolean;
}

const GITHUB_TIMEOUT_MS = 8000;
const MAX_SKILLS = 20;

function buildGitHubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'resume-builder-app',
  };
  if (env.githubToken) {
    headers.Authorization = `Bearer ${env.githubToken}`;
  }
  return headers;
}

async function fetchGitHubJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
  } catch {
    throw new AppError(
      502,
      'GITHUB_UPSTREAM_ERROR',
      'Failed to fetch data from GitHub API'
    );
  }

  if (response.status === 404) {
    throw new AppError(404, 'NOT_FOUND', 'GitHub user not found');
  }

  if (response.status === 403 || response.status === 429) {
    throw new AppError(
      429,
      'GITHUB_RATE_LIMIT',
      'GitHub API rate limit exceeded. Try again later or configure GITHUB_TOKEN.'
    );
  }

  if (!response.ok) {
    throw new AppError(
      502,
      'GITHUB_UPSTREAM_ERROR',
      'Failed to fetch data from GitHub API'
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new AppError(
      502,
      'GITHUB_UPSTREAM_ERROR',
      'Failed to fetch data from GitHub API'
    );
  }
}

export async function fetchGitHubProfileAndRepos(
  username: string
): Promise<GitHubImportResponse> {
  const encodedUsername = encodeURIComponent(username);
  const headers = buildGitHubHeaders();

  const userUrl = `https://api.github.com/users/${encodedUsername}`;
  const reposUrl = `https://api.github.com/users/${encodedUsername}/repos?sort=updated&per_page=10&type=owner`;

  const [userData, reposData] = await Promise.all([
    fetchGitHubJson<GitHubUserApiResponse>(userUrl, headers),
    fetchGitHubJson<GitHubRepoApiResponse[]>(reposUrl, headers),
  ]);

  const repos = Array.isArray(reposData) ? reposData : [];
  const nonForkRepos = repos.filter((repo) => !repo.fork);
  const selectedRepos = nonForkRepos.length > 0 ? nonForkRepos : repos;

  const skillCounts = new Map<string, number>();
  const addSkill = (raw: string | null | undefined) => {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    skillCounts.set(trimmed, (skillCounts.get(trimmed) ?? 0) + 1);
  };

  const projects: ProjectItem[] = selectedRepos.map((repo) => {
    addSkill(repo.language);
    const topics = Array.isArray(repo.topics) ? repo.topics : [];
    for (const topic of topics) {
      addSkill(topic);
    }

    const techSet = new Set<string>();
    if (typeof repo.language === 'string' && repo.language.trim()) {
      techSet.add(repo.language.trim());
    }
    for (const topic of topics) {
      if (typeof topic === 'string' && topic.trim()) {
        techSet.add(topic.trim());
      }
    }

    const normalizedDescription =
      typeof repo.description === 'string' && repo.description.trim().length > 0
        ? repo.description.trim()
        : undefined;

    return {
      name: repo.name,
      ...(normalizedDescription !== undefined
        ? { description: normalizedDescription }
        : {}),
      url: repo.html_url,
      technologies: Array.from(techSet),
      stars: typeof repo.stargazers_count === 'number' ? repo.stargazers_count : 0,
    };
  });

  const skills = Array.from(skillCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_SKILLS)
    .map(([skill]) => skill);

  const normalizedBlog =
    typeof userData.blog === 'string' && userData.blog.trim().length > 0
      ? userData.blog.trim()
      : null;

  return {
    profile: {
      username: userData.login,
      fullName: userData.name ?? null,
      bio: userData.bio ?? null,
      avatarUrl: userData.avatar_url,
      location: userData.location ?? null,
      blog: normalizedBlog,
      profileUrl: userData.html_url,
    },
    skills,
    projects,
  };
}
