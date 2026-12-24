import { Router } from 'express';
import {
  correctQuoteField,
  downloadQuoteFile,
  downloadTemplate,
  getQuote,
  requestRevision,
} from '../controllers/quote.controller.js';
import { requireAuth, requireRole } from '../_middlewares/auth.middleware.js';

const router = Router();

router.use(requireAuth);

// Keep /template before /:id so Express doesn't treat "template" as a quote ID.
router.get('/template', downloadTemplate);
router.get('/:id', getQuote);
router.get('/:id/file', downloadQuoteFile);
router.patch('/:id/fields', requireRole('buyer'), correctQuoteField);
router.post('/:id/revision', requireRole('buyer'), requestRevision);

export default router;
