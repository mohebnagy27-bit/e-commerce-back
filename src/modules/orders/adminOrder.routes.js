import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import { changeStatus, getAdmin, listAdmin } from './order.controller.js';
const router = Router(); router.use(authenticate, requireAdmin); router.get('/', listAdmin); router.get('/:orderId', getAdmin); router.patch('/:orderId/status', changeStatus); export default router;
