import { AppError } from '../../utils/AppError.js';
import { asObject, finish } from '../../utils/validation.js';
import { readDeliveryAddress } from '../orders/order.validation.js';

export function validateSavedAddressBody(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    errors.push({ field: 'body', message: 'body must be an object.' });
  }
  const address = readDeliveryAddress(asObject(body), errors);
  return finish(errors, address);
}

export const addressConflict = () => new AppError(
  'Saved address changed concurrently. Please retry.',
  409,
  { code: 'ADDRESS_CONFLICT' }
);
