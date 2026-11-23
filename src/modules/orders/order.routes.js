import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireCustomer } from '../../middlewares/authorize.js';
import { cancelMine, checkout, getMine, listMine } from './order.controller.js';
import { checkoutLimiter } from '../../middlewares/rateLimiters.js';
const router = Router(); router.use(authenticate, requireCustomer); router.post('/checkout', checkoutLimiter, checkout); router.get('/', listMine); router.get('/:orderId', getMine); router.post('/:orderId/cancel', cancelMine); export default router;
