import { Router } from 'express';
import { getPublicCategory, listPublicCategories } from './category.controller.js';

const router = Router();

router.get('/', listPublicCategories);
router.get('/:id', getPublicCategory);

export default router;
