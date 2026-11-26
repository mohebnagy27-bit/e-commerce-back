import { AppError } from '../../utils/AppError.js';
import { asObject, finish } from '../../utils/validation.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value, field, errors, max) {
  if (typeof value !== 'string' || !value.trim()) {
    errors.push({ field, message: `${field} is required.` });
    return '';
  }
  const result = value.trim();
  if (result.length > max) errors.push({ field, message: `${field} must be at most ${max} characters.` });
  return result;
}

export function validateCreateContactMessage(body) {
  const input = asObject(body); const errors = [];
  const email = text(input.email, 'email', errors, 320).toLowerCase();
  if (email && !EMAIL.test(email)) errors.push({ field: 'email', message: 'email must be a valid address.' });
  return finish(errors, { name: text(input.name, 'name', errors, 120), email, subject: text(input.subject, 'subject', errors, 200), message: text(input.message, 'message', errors, 5000) });
}

export function validateMessageId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError('Validation failed.', 400, { code: 'VALIDATION_ERROR', details: [{ field: 'messageId', message: 'messageId must be a valid UUID.' }] });
  }
  return value.toLowerCase();
}
