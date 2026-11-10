import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireCustomer } from '../../middlewares/authorize.js';
import { csrfGuard } from '../../middlewares/csrfGuard.js';
import { loginLimiter, refreshLimiter, registerLimiter } from '../../middlewares/rateLimiters.js';
import { createRoleHandlers, googleLogin, register } from './auth.controller.js';

const router = Router();
const customer = createRoleHandlers('CUSTOMER');

router.post('/register', registerLimiter, register);
router.post('/login', loginLimiter, customer.login);
router.post('/google', loginLimiter, googleLogin);
router.post('/refresh', refreshLimiter, csrfGuard, customer.refresh);
router.post('/logout', csrfGuard, customer.logout);
router.get('/me', authenticate, requireCustomer, customer.me);

export default router;