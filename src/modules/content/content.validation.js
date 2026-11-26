import { AppError } from '../../utils/AppError.js';
import { asObject, finish, readOptionalBoolean } from '../../utils/validation.js';

const KEY = /^[a-z][a-z0-9-]{0,79}$/;
const MAX_JSON_BYTES = 100 * 1024;

function readKey(value, errors) {
  if (typeof value !== 'string' || !KEY.test(value)) {
    errors.push({ field: 'key', message: 'key must use lowercase letters, numbers, and hyphens (max 80 characters).' });
    return undefined;
  }
  return value;
}

function readValue(value, errors, required) {
  if (value === undefined) {
    if (required) errors.push({ field: 'value', message: 'value is required.' });
    return undefined;
  }
  if (value === null || typeof value !== 'object') {
    errors.push({ field: 'value', message: 'value must be a JSON object or array.' });
    return undefined;
  }
  try {
    if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_JSON_BYTES) {
      errors.push({ field: 'value', message: 'value must be 100 KB or smaller.' });
      return undefined;
    }
  } catch {
    errors.push({ field: 'value', message: 'value must be valid JSON.' });
    return undefined;
  }
  return value;
}

function readSortOrder(value, errors) {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 0 || value > 100000) {
    errors.push({ field: 'sortOrder', message: 'sortOrder must be an integer between 0 and 100000.' });
    return undefined;
  }
  return value;
}

export function validateCreateContent(body) {
  const input = asObject(body); const errors = [];
  return finish(errors, {
    key: readKey(input.key, errors),
    value: readValue(input.value, errors, true),
    isActive: readOptionalBoolean(input.isActive, 'isActive', errors) ?? true,
    sortOrder: readSortOrder(input.sortOrder, errors) ?? 0,
  });
}

export function validateUpdateContent(body) {
  const input = asObject(body); const errors = [];
  const value = readValue(input.value, errors, false);
  const isActive = readOptionalBoolean(input.isActive, 'isActive', errors);
  const sortOrder = readSortOrder(input.sortOrder, errors);
  const data = Object.fromEntries(Object.entries({ value, isActive, sortOrder }).filter(([, item]) => item !== undefined));
  if (!Object.keys(data).length && !errors.length) errors.push({ field: 'body', message: 'At least one field to update is required.' });
  return finish(errors, data);
}

export function validateContentKey(value) {
  if (typeof value !== 'string' || !KEY.test(value)) {
    throw new AppError('Validation failed.', 400, { code: 'VALIDATION_ERROR', details: [{ field: 'key', message: 'Invalid content key.' }] });
  }
  return value;
}
