import { z } from 'zod';

const GITHUB_USERNAME_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

export const githubUsernameParamSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(GITHUB_USERNAME_REGEX, 'Invalid GitHub username'),
});
