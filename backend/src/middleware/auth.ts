import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../db/prisma';
import { JwtPayload, UserDTO } from '../types/dto';
import { AppError } from '../utils/AppError';
import { toUserDTO } from '../utils/mappers';

async function authenticateFromHeader(
  authHeader: string | undefined
): Promise<UserDTO | null> {
  if (!authHeader) {
    return null;
  }

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1].trim()) {
    return null;
  }

  const token = parts[1].trim();
  const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload;

  if (!decoded || typeof decoded !== 'object' || typeof decoded.userId !== 'string') {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.userId },
  });

  if (!user) {
    return null;
  }

  return toUserDTO(user);
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await authenticateFromHeader(req.headers.authorization);
    if (!user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Unauthorized'));
    }
    req.user = user;
    next();
  } catch {
    next(new AppError(401, 'UNAUTHORIZED', 'Unauthorized'));
  }
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await authenticateFromHeader(req.headers.authorization);
    if (user) {
      req.user = user;
    }
  } catch {
    // Ignore invalid/expired token in optionalAuth; route handler enforces visibility rules.
  }
  next();
}
