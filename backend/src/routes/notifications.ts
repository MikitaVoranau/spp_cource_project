import { NextFunction, Request, Response, Router } from 'express';
import { requireAuth } from '../middleware/auth';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notificationService';
import { uuidParamSchema } from '../validators/common';
import { listNotificationsQuerySchema } from '../validators/notification.validator';

const router = Router();

router.use(requireAuth);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = listNotificationsQuerySchema.parse(req.query);
    const result = await listNotifications(req.user!.id, query);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/read-all', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await markAllNotificationsRead(req.user!.id);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/read', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = uuidParamSchema.parse(req.params);
    const notification = await markNotificationRead(id, req.user!.id);
    res.status(200).json({ notification });
  } catch (err) {
    next(err);
  }
});

export default router;
