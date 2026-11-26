import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import {
  createCategory,
  deleteCategory,
  getAdminCategory,
  listAdminCategories,
  removeCategoryImage,
  setCategoryStatus,
  uploadCategoryImage,
  updateCategory,
} from './category.controller.js';

const router = Router();

router.use(authenticate, requireAdmin);

router.get('/', listAdminCategories);
router.post('/', createCategory);
router.get('/:id', getAdminCategory);
router.patch('/:id/status', setCategoryStatus);
router.patch('/:id', updateCategory);
router.post('/:id/image', uploadCategoryImage);
router.delete('/:id/image', removeCategoryImage);
router.delete('/:id', deleteCategory);

export default router;
