import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { ApiErrorResponse } from '../types/dto';
import { AppError } from '../utils/AppError';

export function notFoundHandler(_req: Request, res: Response): void {
  const body: ApiErrorResponse = {
    error: 'Resource not found',
    code: 'NOT_FOUND',
  };
  res.status(404).json(body);
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    const body: ApiErrorResponse = {
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof ZodError) {
    const body: ApiErrorResponse = {
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join('.') : 'body',
        message: issue.message,
      })),
    };
    res.status(400).json(body);
    return;
  }

  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    const body: ApiErrorResponse = {
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: [{ field: 'body', message: 'Malformed JSON request body' }],
    };
    res.status(400).json(body);
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const body: ApiErrorResponse = {
        error: 'User with this email already exists',
        code: 'CONFLICT',
      };
      res.status(409).json(body);
      return;
    }
    if (err.code === 'P2025') {
      const body: ApiErrorResponse = {
        error: 'Resource not found',
        code: 'NOT_FOUND',
      };
      res.status(404).json(body);
      return;
    }
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('[Unhandled Error]', err);
  }

  const body: ApiErrorResponse = {
    error: 'Internal server error',
    code: 'INTERNAL_SERVER_ERROR',
  };
  res.status(500).json(body);
}
