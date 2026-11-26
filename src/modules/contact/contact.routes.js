import { Router } from 'express';
import { create, list, markRead } from './contact.controller.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import { contactLimiter } from '../../middlewares/rateLimiters.js';

export const contactRoutes = Router();
contactRoutes.post('/', contactLimiter, create);

export const adminContactRoutes = Router();
adminContactRoutes.use(authenticate, requireAdmin);
adminContactRoutes.get('/', list);
adminContactRoutes.patch('/:messageId/read', markRead);
