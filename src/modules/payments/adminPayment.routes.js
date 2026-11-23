import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import { confirm, getAdmin } from './payment.controller.js';

const router = Router();
router.use(authenticate, requireAdmin);
router.get('/:orderId/payment', getAdmin);
router.post('/:orderId/payment/confirm', confirm);
export default router;
