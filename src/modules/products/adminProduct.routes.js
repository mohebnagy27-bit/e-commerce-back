import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import { archive, create, getAdmin, listAdmin, primary, removeImage, reorder, unarchive, update, upload } from './product.controller.js';
const router = Router(); router.use(authenticate, requireAdmin);
router.get('/', listAdmin); router.post('/', create); router.get('/:productId', getAdmin); router.patch('/:productId', update); router.delete('/:productId', archive);
router.post('/:productId/unarchive', unarchive);
router.post('/:productId/images', upload); router.put('/:productId/images/order', reorder); router.put('/:productId/images/:imageId/primary', primary); router.delete('/:productId/images/:imageId', removeImage);
export default router;
