import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireCustomer } from '../../middlewares/authorize.js';
import { getMine, updateMine } from './address.controller.js';

const router = Router();
router.use(authenticate, requireCustomer);
router.get('/me', getMine);
router.put('/me', updateMine);
export default router;
