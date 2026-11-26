import { Router } from 'express';
import { create, getAdmin, listAdmin, listPublic, remove, update } from './content.controller.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';

export const publicContentRoutes = Router();
publicContentRoutes.get('/', listPublic);

export const adminContentRoutes = Router();
adminContentRoutes.use(authenticate, requireAdmin);
adminContentRoutes.get('/', listAdmin);
adminContentRoutes.get('/:key', getAdmin);
adminContentRoutes.post('/', create);
adminContentRoutes.patch('/:key', update);
adminContentRoutes.delete('/:key', remove);
