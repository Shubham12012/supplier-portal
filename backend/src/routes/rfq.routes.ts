import { Router } from 'express';
import multer from 'multer';
import {
  approveAward,
  getAward,
  rejectAward,
  submitAward,
} from '../controllers/award.controller.js';
import { createComment, listComments } from '../controllers/comment.controller.js';
import { listQuotesForRfq, uploadQuote } from '../controllers/quote.controller.js';
import {
  approveRfq,
  createRfq,
  getRfq,
  listRfqs,
  sendRfq,
  updateBidList,
} from '../controllers/rfq.controller.js';
import { requireAuth, requireRole } from '../_middlewares/auth.middleware.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 }, // 30 MB limit matching assessment brief
});

const router = Router();

router.use(requireAuth);

router.get('/', listRfqs);
router.get('/:id', getRfq);
router.post('/', requireRole('buyer'), createRfq);
router.put('/:id/bid-list', requireRole('buyer'), updateBidList);
router.post('/:id/approve', requireRole('manager'), approveRfq);
router.post('/:id/send', requireRole('buyer'), sendRfq);
router.get('/:rfqId/quotes', listQuotesForRfq);
router.post('/:rfqId/quotes', requireRole('supplier'), upload.single('file'), uploadQuote);
router.get('/:rfqId/comments', listComments);
router.post('/:rfqId/comments', createComment);
router.get('/:rfqId/award', getAward);
router.post('/:rfqId/award', requireRole('buyer'), submitAward);
router.post('/:rfqId/award/approve', requireRole('manager'), approveAward);
router.post('/:rfqId/award/reject', requireRole('manager'), rejectAward);

export default router;
