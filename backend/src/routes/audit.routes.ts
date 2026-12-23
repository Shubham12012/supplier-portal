import { Router } from 'express';
import { listAuditLogs } from '../controllers/audit.controller.js';
import { requireAuth, requireRole } from '../_middlewares/auth.middleware.js';

const router = Router();

// Audit log is readable by manager only.
router.use(requireAuth, requireRole('manager'));

router.get('/', listAuditLogs);

export default router;
