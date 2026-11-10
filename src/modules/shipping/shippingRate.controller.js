import { asyncHandler } from '../../utils/asyncHandler.js';
import { validateIdParam } from '../../utils/validation.js';
import * as shippingService from './shippingRate.service.js';
import { toAdminShippingRate, toPublicShippingRate } from './shippingRate.serializer.js';
import {
  normalizeGovernorateParam,
  validateCreateShippingRateBody,
  validateShippingStatusBody,
  validateUpdateShippingRateBody,
} from './shippingRate.validation.js';

// ---------- Public ----------

export const listPublicShippingRates = asyncHandler(async (req, res) => {
  const rates = await shippingService.listPublicShippingRates();
  res.status(200).json({ success: true, data: { shippingRates: rates.map(toPublicShippingRate) } });
});

export const getPublicShippingRate = asyncHandler(async (req, res) => {
  const rate = await shippingService.getPublicShippingRate(normalizeGovernorateParam(req.params.code));
  res.status(200).json({ success: true, data: { shippingRate: toPublicShippingRate(rate) } });
});

// ---------- Admin ----------

export const listAdminShippingRates = asyncHandler(async (req, res) => {
  const rates = await shippingService.listAdminShippingRates();
  res.status(200).json({ success: true, data: { shippingRates: rates.map(toAdminShippingRate) } });
});

export const listGovernorateOptions = asyncHandler(async (req, res) => {
  const governorates = await shippingService.listGovernorateOptions();
  res.status(200).json({ success: true, data: { governorates } });
});

export const getAdminShippingRate = asyncHandler(async (req, res) => {
  const rate = await shippingService.getAdminShippingRate(validateIdParam(req.params.id));
  res.status(200).json({ success: true, data: { shippingRate: toAdminShippingRate(rate) } });
});

export const createShippingRate = asyncHandler(async (req, res) => {
  const input = validateCreateShippingRateBody(req.body);
  const rate = await shippingService.createShippingRate(input);
  res.status(201).json({
    success: true,
    message: 'Shipping rate created successfully.',
    data: { shippingRate: toAdminShippingRate(rate) },
  });
});

export const updateShippingRate = asyncHandler(async (req, res) => {
  const id = validateIdParam(req.params.id);
  const changes = validateUpdateShippingRateBody(req.body);
  const rate = await shippingService.updateShippingRate(id, changes);
  res.status(200).json({
    success: true,
    message: 'Shipping rate updated successfully.',
    data: { shippingRate: toAdminShippingRate(rate) },
  });
});

export const setShippingRateStatus = asyncHandler(async (req, res) => {
  const id = validateIdParam(req.params.id);
  const { isActive } = validateShippingStatusBody(req.body);
  const rate = await shippingService.updateShippingRate(id, { isActive });
  res.status(200).json({
    success: true,
    message: isActive ? 'Shipping rate activated.' : 'Shipping rate deactivated.',
    data: { shippingRate: toAdminShippingRate(rate) },
  });
});

export const deleteShippingRate = asyncHandler(async (req, res) => {
  await shippingService.deleteShippingRate(validateIdParam(req.params.id));
  res.status(200).json({ success: true, message: 'Shipping rate deleted successfully.' });
});