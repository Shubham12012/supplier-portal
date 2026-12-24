import { Router } from 'express';
import {
  listNotifications,
  markAllRead,
} from '../controllers/notification.controller.js';
import { requireAuth } from '../_middlewares/auth.middleware.js';

const router = Router();

router.use(requireAuth);

router.get('/', listNotifications);
router.post('/read-all', markAllRead);

export default router;
