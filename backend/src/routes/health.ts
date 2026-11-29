import { Router, Request, Response } from 'express';
import { prisma } from '../db/prisma';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  const timestamp = new Date().toISOString();
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      status: 'ok',
      database: 'connected',
      timestamp,
    });
  } catch {
    res.status(503).json({
      status: 'error',
      database: 'disconnected',
      timestamp,
    });
  }
});

export default router;
