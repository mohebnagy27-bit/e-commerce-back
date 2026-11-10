import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import { csrfGuard } from '../../middlewares/csrfGuard.js';
import { loginLimiter, refreshLimiter } from '../../middlewares/rateLimiters.js';
import { createRoleHandlers } from './auth.controller.js';

const router = Router();
const admin = createRoleHandlers('ADMIN');

router.post('/login', loginLimiter, admin.login);
router.post('/refresh', refreshLimiter, csrfGuard, admin.refresh);
router.post('/logout', csrfGuard, admin.logout);
router.get('/me', authenticate, requireAdmin, admin.me);

export default router;