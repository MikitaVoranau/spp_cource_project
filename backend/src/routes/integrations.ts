import { NextFunction, Request, Response, Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { fetchGitHubProfileAndRepos } from '../services/githubService';
import { githubUsernameParamSchema } from '../validators/integration.validator';

const router = Router();

router.get(
  '/github/:username',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { username } = githubUsernameParamSchema.parse(req.params);
      const data = await fetchGitHubProfileAndRepos(username);
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
