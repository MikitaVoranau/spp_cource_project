import { NextFunction, Request, Response, Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { loginUser, registerUser } from '../services/authService';
import { loginSchema, registerSchema } from '../validators/auth.validator';

const router = Router();

router.post(
  '/register',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = registerSchema.parse(req.body);
      const result = await registerUser(input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = loginSchema.parse(req.body);
    const result = await loginUser(input);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req: Request, res: Response) => {
  res.status(200).json({
    user: req.user,
  });
});

export default router;
