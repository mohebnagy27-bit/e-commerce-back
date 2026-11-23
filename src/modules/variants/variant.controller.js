import { asyncHandler } from '../../utils/asyncHandler.js';
import { validateIdParam } from '../../utils/validation.js';
import * as inventoryService from './inventory.service.js';
import * as variantService from './variant.service.js';
import { toAdminVariant } from './variant.serializer.js';
import {
  validateAdjustStockBody,
  validateCreateVariantBody,
  validateSetStockBody,
  validateUpdateVariantBody,
  validateVariantListQuery,
  validateVariantStatusBody,
} from './variant.validation.js';

const variantId = (req) => validateIdParam(req.params.variantId, 'variantId');

export const listProductVariants = asyncHandler(async (req, res) => {
  const productId = validateIdParam(req.params.productId, 'productId');
  const query = validateVariantListQuery(req.query);
  const variants = await variantService.listVariants(productId, query);
  res.status(200).json({ success: true, data: { variants: variants.map(toAdminVariant) } });
});

export const createVariant = asyncHandler(async (req, res) => {
  const productId = validateIdParam(req.params.productId, 'productId');
  const input = validateCreateVariantBody(req.body);
  const variant = await variantService.createVariant(productId, input);
  res.status(201).json({
    success: true,
    message: 'Variant created successfully.',
    data: { variant: toAdminVariant(variant) },
  });
});

export const getVariant = asyncHandler(async (req, res) => {
  const variant = await variantService.getVariant(variantId(req));
  res.status(200).json({ success: true, data: { variant: toAdminVariant(variant) } });
});

export const updateVariant = asyncHandler(async (req, res) => {
  const id = variantId(req);
  const changes = validateUpdateVariantBody(req.body);
  const variant = await variantService.updateVariant(id, changes);
  res.status(200).json({
    success: true,
    message: 'Variant updated successfully.',
    data: { variant: toAdminVariant(variant) },
  });
});

export const setVariantStatus = asyncHandler(async (req, res) => {
  const id = variantId(req);
  const { isActive } = validateVariantStatusBody(req.body);
  const variant = await variantService.updateVariant(id, { isActive });
  res.status(200).json({
    success: true,
    message: isActive ? 'Variant activated.' : 'Variant deactivated.',
    data: { variant: toAdminVariant(variant) },
  });
});

export const deleteVariant = asyncHandler(async (req, res) => {
  const { mode } = await variantService.deleteVariant(variantId(req));
  res.status(200).json({
    success: true,
    message:
      mode === 'soft'
        ? 'The variant is referenced by orders, so it was archived instead of deleted.'
        : 'Variant deleted successfully.',
    data: { mode },
  });
});

export const restoreVariant = asyncHandler(async (req, res) => {
  const variant = await variantService.restoreVariant(variantId(req));
  res.status(200).json({
    success: true,
    message: 'Variant restored. It remains inactive until you activate it.',
    data: { variant: toAdminVariant(variant) },
  });
});

export const getStock = asyncHandler(async (req, res) => {
  const stock = await inventoryService.getStock(variantId(req));
  res.status(200).json({ success: true, data: { stock } });
});

export const setStock = asyncHandler(async (req, res) => {
  const id = variantId(req);
  const { quantity, expectedQuantity } = validateSetStockBody(req.body);
  const stock = await inventoryService.setStock(id, quantity, expectedQuantity);
  res.status(200).json({ success: true, message: 'Stock updated.', data: { stock } });
});

export const adjustStock = asyncHandler(async (req, res) => {
  const id = variantId(req);
  const { delta } = validateAdjustStockBody(req.body);
  const stock = await inventoryService.adjustStock(id, delta);
  res.status(200).json({ success: true, message: 'Stock adjusted.', data: { stock } });
});