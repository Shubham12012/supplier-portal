import { Router } from 'express';
import {
  changeSupplierState,
  getSupplier,
  listSuppliers,
} from '../controllers/supplier.controller.js';
import { requireAuth, requireRole } from '../_middlewares/auth.middleware.js';

const router = Router();

router.use(requireAuth);

router.get('/', listSuppliers);
router.get('/:id', getSupplier);
router.post('/:id/state', requireRole('manager'), changeSupplierState);

export default router;
