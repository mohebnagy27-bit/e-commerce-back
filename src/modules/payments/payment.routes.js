import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireCustomer } from '../../middlewares/authorize.js';
import { getMine } from './payment.controller.js';

const router = Router();
router.use(authenticate, requireCustomer);
router.get('/:orderId/payment', getMine);
export default router;
