import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
import adminAuthRoutes from './modules/auth/adminAuth.routes.js';
import categoryRoutes from './modules/categories/category.routes.js';
import adminCategoryRoutes from './modules/categories/adminCategory.routes.js';
import shippingRateRoutes from './modules/shipping/shippingRate.routes.js';
import adminShippingRateRoutes from './modules/shipping/adminShippingRate.routes.js';

const router = Router();

router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: "Paula's E-Commerce API is running",
  });
});

// Future feature routers will be mounted here, e.g.:
// router.use('/products', productRoutes);

router.use('/auth', authRoutes);
router.use('/admin/auth', adminAuthRoutes);
router.use('/categories', categoryRoutes);
router.use('/admin/categories', adminCategoryRoutes);
router.use('/shipping-rates', shippingRateRoutes);
router.use('/admin/shipping-rates', adminShippingRateRoutes);

export default router;