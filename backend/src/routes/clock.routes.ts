import { Router } from 'express';
import {
  advanceClockHandler,
  getClock,
  resetClockHandler,
} from '../controllers/clock.controller.js';
import { requireAuth, requireRole } from '../_middlewares/auth.middleware.js';

const router = Router();

router.use(requireAuth);

router.get('/', getClock);
router.post('/advance', requireRole('buyer', 'manager'), advanceClockHandler);
router.post('/reset', requireRole('buyer', 'manager'), resetClockHandler);

export default router;
