import { AppError } from './AppError.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function asObject(body) {
  return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

export function finish(errors, data) {
  if (errors.length > 0) {
    throw new AppError('Validation failed.', 400, { code: 'VALIDATION_ERROR', details: errors });
  }
  return data;
}

export function validateIdParam(value, field = 'id') {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new AppError('Validation failed.', 400, {
      code: 'VALIDATION_ERROR',
      details: [{ field, message: `${field} must be a valid UUID.` }],
    });
  }
  return value.toLowerCase();
}

export function readOptionalBoolean(value, field, errors) {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    errors.push({ field, message: `${field} must be a boolean.` });
    return undefined;
  }
  return value;
}

export function omitUndefined(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}