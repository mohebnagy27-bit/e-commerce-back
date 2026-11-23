import { Router } from 'express';
import { listPublic, getPublic } from './product.controller.js';
const router = Router();
router.get('/', listPublic);
router.get('/:productId', getPublic);
export default router;
