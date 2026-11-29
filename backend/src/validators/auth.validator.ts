import { z } from 'zod';
import { emptyToUndefined } from './common';

export const registerSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email address')
    .max(255, 'Email must be at most 255 characters'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(100, 'Password must be at most 100 characters'),
  name: emptyToUndefined(
    z.string().trim().min(1).max(120, 'Name must be at most 120 characters')
  ),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email address')
    .max(255),
  password: z.string().min(1, 'Password is required').max(100),
});
