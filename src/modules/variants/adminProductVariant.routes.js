import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import { createVariant, listProductVariants } from './variant.controller.js';

const router = Router({ mergeParams: true });

router.use(authenticate, requireAdmin);

router.get('/', listProductVariants);
router.post('/', createVariant);

export default router;