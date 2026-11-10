import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireAdmin } from '../../middlewares/authorize.js';
import {
  createShippingRate,
  deleteShippingRate,
  getAdminShippingRate,
  listAdminShippingRates,
  listGovernorateOptions,
  setShippingRateStatus,
  updateShippingRate,
} from './shippingRate.controller.js';

const router = Router();

router.use(authenticate, requireAdmin);

router.get('/', listAdminShippingRates);
router.post('/', createShippingRate);
router.get('/governorates', listGovernorateOptions); // must stay above '/:id'
router.get('/:id', getAdminShippingRate);
router.patch('/:id/status', setShippingRateStatus);
router.patch('/:id', updateShippingRate);
router.delete('/:id', deleteShippingRate);

export default router;