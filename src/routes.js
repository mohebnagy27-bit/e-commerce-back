import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
import adminAuthRoutes from './modules/auth/adminAuth.routes.js';
import categoryRoutes from './modules/categories/category.routes.js';
import adminCategoryRoutes from './modules/categories/adminCategory.routes.js';
import shippingRateRoutes from './modules/shipping/shippingRate.routes.js';
import adminShippingRateRoutes from './modules/shipping/adminShippingRate.routes.js';
import adminProductVariantRoutes from './modules/variants/adminProductVariant.routes.js';
import adminVariantRoutes from './modules/variants/adminVariant.routes.js';
import orderRoutes from './modules/orders/order.routes.js';
import adminOrderRoutes from './modules/orders/adminOrder.routes.js';
import paymentRoutes from './modules/payments/payment.routes.js';
import adminPaymentRoutes from './modules/payments/adminPayment.routes.js';
import addressRoutes from './modules/addresses/address.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import productRoutes from './modules/products/product.routes.js';
import adminProductRoutes from './modules/products/adminProduct.routes.js';
import { adminContentRoutes, publicContentRoutes } from './modules/content/content.routes.js';
import { adminContactRoutes, contactRoutes } from './modules/contact/contact.routes.js';
import adminAssetRoutes from './modules/assets/asset.routes.js';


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
router.use('/admin/products/:productId/variants', adminProductVariantRoutes);
router.use('/admin/variants', adminVariantRoutes);
router.use('/orders', orderRoutes);
router.use('/admin/orders', adminOrderRoutes);
router.use('/orders', paymentRoutes);
router.use('/admin/orders', adminPaymentRoutes);
router.use('/addresses', addressRoutes);
router.use('/admin/dashboard', dashboardRoutes);
router.use('/products', productRoutes);
router.use('/admin/products', adminProductRoutes);
router.use('/content', publicContentRoutes);
router.use('/admin/content', adminContentRoutes);
router.use('/contact-messages', contactRoutes);
router.use('/admin/contact-messages', adminContactRoutes);
router.use('/admin/assets', adminAssetRoutes);

export default router;
