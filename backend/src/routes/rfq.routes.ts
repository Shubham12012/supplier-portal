import { Router } from 'express';
import {
  approveRfq,
  createRfq,
  getRfq,
  listRfqs,
  sendRfq,
  updateBidList,
} from '../controllers/rfq.controller.js';
import { requireAuth, requireRole } from '../_middlewares/auth.middleware.js';

const router = Router();

router.use(requireAuth);

router.get('/', listRfqs);
router.get('/:id', getRfq);
router.post('/', requireRole('buyer'), createRfq);
router.put('/:id/bid-list', requireRole('buyer'), updateBidList);
router.post('/:id/approve', requireRole('manager'), approveRfq);
router.post('/:id/send', requireRole('buyer'), sendRfq);

export default router;
