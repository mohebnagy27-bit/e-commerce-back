import { findGovernorateByCode } from '../../config/governorates.js';
import { AppError } from '../../utils/AppError.js';
import { asObject, finish, validateIdParam } from '../../utils/validation.js';
import { MAX_STOCK } from '../variants/variant.validation.js';

const METHODS = new Set(['CASH_ON_DELIVERY', 'INSTAPAY', 'VISA']);
const STATUSES = new Set(['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURNED']);
const PHONE = /^\+?[0-9\s\-()]{7,20}$/;
const text = (value, field, errors, { max = 120, optional = false } = {}) => {
  if (value === undefined || value === null) {
    if (!optional) errors.push({ field, message: `${field} is required.` });
    return optional ? null : '';
  }
  if (typeof value !== 'string' || !value.trim()) { errors.push({ field, message: `${field} must be a non-empty string.` }); return ''; }
  const result = value.trim();
  if (result.length > max) errors.push({ field, message: `${field} must be at most ${max} characters.` });
  return result;
};

export function readDeliveryAddress(value, errors) {
  const input = asObject(value);
  const fullName = text(input.fullName, 'deliveryAddress.fullName', errors, { max: 100 });
  const phone = text(input.phone, 'deliveryAddress.phone', errors, { max: 20 });
  if (phone && !PHONE.test(phone)) errors.push({ field: 'deliveryAddress.phone', message: 'phone must be valid.' });
  const governorateCode = text(input.governorateCode, 'deliveryAddress.governorateCode', errors, { max: 50 }).toLowerCase();
  const governorate = findGovernorateByCode(governorateCode);
  if (!governorate && governorateCode) errors.push({ field: 'deliveryAddress.governorateCode', message: 'A supported governorate code is required.' });
  return {
    fullName, phone, governorate,
    city: text(input.city, 'deliveryAddress.city', errors),
    area: text(input.area, 'deliveryAddress.area', errors),
    street: text(input.street, 'deliveryAddress.street', errors),
    buildingNumber: text(input.buildingNumber, 'deliveryAddress.buildingNumber', errors, { max: 50 }),
    apartmentNumber: text(input.apartmentNumber, 'deliveryAddress.apartmentNumber', errors, { max: 50, optional: true }),
    deliveryInstructions: text(input.deliveryInstructions, 'deliveryAddress.deliveryInstructions', errors, { max: 2000, optional: true }),
  };
}

export function validateCheckoutBody(body) {
  const input = asObject(body); const errors = [];
  let checkoutKey = '';
  try { checkoutKey = validateIdParam(input.checkoutKey, 'checkoutKey'); } catch (error) { errors.push(...(error.details ?? [])); }
  const paymentMethod = typeof input.paymentMethod === 'string' ? input.paymentMethod : '';
  if (!METHODS.has(paymentMethod)) errors.push({ field: 'paymentMethod', message: 'paymentMethod must be CASH_ON_DELIVERY, INSTAPAY, or VISA.' });
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 100) errors.push({ field: 'items', message: 'items must contain 1 to 100 entries.' });
  const items = [];
  for (const [index, item] of (Array.isArray(input.items) ? input.items : []).entries()) {
    const row = asObject(item); let productId = ''; let variantId = '';
    try { productId = validateIdParam(row.productId, `items[${index}].productId`); } catch (error) { errors.push(...(error.details ?? [])); }
    try { variantId = validateIdParam(row.variantId, `items[${index}].variantId`); } catch (error) { errors.push(...(error.details ?? [])); }
    if (!Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > MAX_STOCK) errors.push({ field: `items[${index}].quantity`, message: `quantity must be an integer between 1 and ${MAX_STOCK}.` });
    items.push({ productId, variantId, quantity: row.quantity });
  }
  const deliveryAddress = readDeliveryAddress(input.deliveryAddress, errors);
  const grouped = new Map();
  for (const item of items) {
    const key = `${item.productId}:${item.variantId}`; const prior = grouped.get(key);
    const quantity = (prior?.quantity ?? 0) + item.quantity;
    if (quantity > MAX_STOCK) errors.push({ field: 'items', message: 'Combined duplicate quantity exceeds the allowed maximum.' });
    grouped.set(key, { ...item, quantity });
  }
  return finish(errors, { checkoutKey, paymentMethod, items: [...grouped.values()].sort((a, b) => a.variantId.localeCompare(b.variantId)), deliveryAddress });
}

export function validateOrderId(value) { return validateIdParam(value, 'orderId'); }
export function validateStatusUpdate(body) {
  const input = asObject(body); const errors = [];
  const status = typeof input.status === 'string' ? input.status : '';
  if (!STATUSES.has(status)) errors.push({ field: 'status', message: 'status is invalid.' });
  const note = input.note === undefined ? null : text(input.note, 'note', errors, { max: 2000, optional: true });
  return finish(errors, { status, note });
}
export function validateListQuery(query) {
  const status = query?.status;
  if (status !== undefined && !STATUSES.has(status)) throw new AppError('Validation failed.', 400, { code: 'VALIDATION_ERROR', details: [{ field: 'status', message: 'status is invalid.' }] });
  const paymentMethod = query?.paymentMethod;
  if (paymentMethod !== undefined && !METHODS.has(paymentMethod)) throw new AppError('Validation failed.', 400, { code: 'VALIDATION_ERROR', details: [{ field: 'paymentMethod', message: 'paymentMethod is invalid.' }] });
  const page = Number(query?.page ?? 1); const pageSize = Number(query?.pageSize ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new AppError('Validation failed.', 400, { code: 'VALIDATION_ERROR' });
  const search = typeof query?.search === 'string' ? query.search.trim().slice(0, 120) : '';
  return { status, paymentMethod, search, page, pageSize };
}
