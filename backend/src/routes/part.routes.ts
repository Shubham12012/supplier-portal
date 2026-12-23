import { Router } from 'express';
import { listParts } from '../controllers/part.controller.js';
import { requireAuth, requireRole } from '../_middlewares/auth.middleware.js';

const router = Router();

// Internal staff only — suppliers only see parts inside RFQs they are invited to.
router.use(requireAuth, requireRole('buyer', 'manager'));

router.get('/', listParts);

export default router;
