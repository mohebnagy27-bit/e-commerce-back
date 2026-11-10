import { Router } from 'express';
import { getPublicShippingRate, listPublicShippingRates } from './shippingRate.controller.js';

const router = Router();

router.get('/', listPublicShippingRates);
router.get('/:code', getPublicShippingRate);

export default router;