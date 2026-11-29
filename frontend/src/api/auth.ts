import { apiFetch } from './client';
import type { AuthResponse, UserDTO } from '../types/api';

export interface RegisterInput {
  email: string;
  password: string;
  name?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export async function registerUser(input: RegisterInput): Promise<AuthResponse> {
  const payload: { email: string; password: string; name?: string } = {
    email: input.email.trim().toLowerCase(),
    password: input.password,
  };
  const trimmedName = input.name?.trim();
  if (trimmedName) {
    payload.name = trimmedName;
  }

  return apiFetch<AuthResponse>('/api/auth/register', {
    method: 'POST',
    auth: false,
    body: payload,
  });
}

export async function loginUser(input: LoginInput): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: {
      email: input.email.trim().toLowerCase(),
      password: input.password,
    },
  });
}

export async function fetchCurrentUser(): Promise<{ user: UserDTO }> {
  return apiFetch<{ user: UserDTO }>('/api/auth/me', {
    method: 'GET',
    auth: true,
  });
}
