import { AppError } from '../../utils/AppError.js';
import { asObject, finish } from '../../utils/validation.js';

export function validateConfirmationBody(body) {
  const input = asObject(body);
  const errors = [];
  if (body !== undefined && (!body || typeof body !== 'object' || Array.isArray(body))) {
    errors.push({ field: 'body', message: 'body must be an object.' });
  }
  let adminNote = null;
  if (input.adminNote !== undefined && input.adminNote !== null) {
    if (typeof input.adminNote !== 'string' || !input.adminNote.trim()) {
      errors.push({ field: 'adminNote', message: 'adminNote must be a non-empty string when provided.' });
    } else if (input.adminNote.trim().length > 2000) {
      errors.push({ field: 'adminNote', message: 'adminNote must be at most 2000 characters.' });
    } else {
      adminNote = input.adminNote.trim();
    }
  }
  return finish(errors, { adminNote });
}

export function paymentNotFound() {
  return new AppError('Payment not found.', 404, { code: 'PAYMENT_NOT_FOUND' });
}
