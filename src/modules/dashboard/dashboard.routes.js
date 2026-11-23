import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import { salesComparison, statistics } from './dashboard.controller.js';

const router = Router();
router.use(authenticate, requireAdmin);
router.get('/statistics', statistics);
router.get('/sales-comparison', salesComparison);
export default router;
