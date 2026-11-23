import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import {
  adjustStock,
  deleteVariant,
  getStock,
  getVariant,
  restoreVariant,
  setStock,
  setVariantStatus,
  updateVariant,
} from './variant.controller.js';

const router = Router();

router.use(authenticate, requireAdmin);

router.get('/:variantId', getVariant);
router.patch('/:variantId/status', setVariantStatus);
router.post('/:variantId/restore', restoreVariant);
router.get('/:variantId/stock', getStock);
router.put('/:variantId/stock', setStock);
router.post('/:variantId/stock/adjust', adjustStock);
router.patch('/:variantId', updateVariant);
router.delete('/:variantId', deleteVariant);

export default router;