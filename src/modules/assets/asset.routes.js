import { Router } from 'express';
import { list, remove, upload } from './asset.controller.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';

const router = Router();
router.use(authenticate, requireAdmin);
router.get('/', list);
router.post('/', upload);
router.delete('/:assetId', remove);
export default router;
