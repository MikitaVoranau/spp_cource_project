import { NextFunction, Request, Response, Router } from 'express';
import { getPublicResumeById } from '../services/resumeService';
import { uuidParamSchema } from '../validators/common';

const router = Router();

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = uuidParamSchema.parse(req.params);
    const resume = await getPublicResumeById(id);
    res.status(200).json({ resume });
  } catch (err) {
    next(err);
  }
});

export default router;
