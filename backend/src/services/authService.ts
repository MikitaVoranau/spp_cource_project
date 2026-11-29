import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../db/prisma';
import { JwtPayload, UserDTO } from '../types/dto';
import { AppError } from '../utils/AppError';
import { toUserDTO } from '../utils/mappers';

const SALT_ROUNDS = 10;

function signAuthToken(user: { id: string; email: string }): string {
  const payload: JwtPayload = {
    userId: user.id,
    email: user.email,
  };
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export async function registerUser(input: {
  email: string;
  password: string;
  name?: string;
}): Promise<{ token: string; user: UserDTO }> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (existing) {
    throw new AppError(409, 'CONFLICT', 'User with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      name: input.name ?? null,
    },
  });

  const token = signAuthToken(user);
  return {
    token,
    user: toUserDTO(user),
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<{ token: string; user: UserDTO }> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
  }

  const token = signAuthToken(user);
  return {
    token,
    user: toUserDTO(user),
  };
}
