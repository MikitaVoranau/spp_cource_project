import { NextFunction, Request, Response, Router } from 'express';
import { optionalAuth, requireAuth } from '../middleware/auth';
import { createAndBroadcastNotification } from '../services/notificationService';
import { generateResumePdfBuffer } from '../services/pdfService';
import {
  createResume,
  deleteResume,
  getResumeById,
  listResumes,
  updateResume,
} from '../services/resumeService';
import { uuidParamSchema } from '../validators/common';
import {
  createResumeSchema,
  listResumesQuerySchema,
  updateResumeSchema,
} from '../validators/resume.validator';

const router = Router();

router.get('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = listResumesQuerySchema.parse(req.query);
    const result = await listResumes(req.user!.id, query);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = createResumeSchema.parse(req.body);
    const resume = await createResume(req.user!.id, input);
    res.status(201).json({ resume });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/:id/export-pdf',
  optionalAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const resume = await getResumeById(id, req.user?.id);
      const pdfBuffer = await generateResumePdfBuffer(resume);

      await createAndBroadcastNotification({
        userId: resume.userId,
        resumeId: resume.id,
        type: 'EXPORT_PDF',
        message: `Экспортирован PDF для резюме «${resume.title}»`,
      });

      const encodedName = encodeURIComponent(resume.title || `resume-${resume.id}`);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="resume-${resume.id}.pdf"; filename*=UTF-8''${encodedName}.pdf`
      );
      res.status(200).send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id',
  optionalAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const resume = await getResumeById(id, req.user?.id);
      res.status(200).json({ resume });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/:id',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const input = updateResumeSchema.parse(req.body);
      const resume = await updateResume(id, req.user!.id, input);
      res.status(200).json({ resume });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = uuidParamSchema.parse(req.params);
      const deleted = await deleteResume(id, req.user!.id);
      res.status(200).json({
        message: 'Resume deleted successfully',
        id: deleted.id,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
