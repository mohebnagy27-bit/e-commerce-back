import { parseMoney } from '../../utils/money.js';
import { asObject, finish, omitUndefined, readOptionalBoolean } from '../../utils/validation.js';

export const DEFAULT_COLOR = 'Default';
export const DEFAULT_SIZE = 'One Size';
export const MAX_STOCK = 1_000_000;

const OPTION_MAX_LENGTH = 50;
const SKU_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function normalizeOption(value) {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ');
}

function readOption(value, field, errors) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    errors.push({ field, message: `${field} must be a string.` });
    return undefined;
  }
  const option = normalizeOption(value);
  if (option === '') {
    errors.push({ field, message: `${field} must not be empty.` });
    return undefined;
  }
  if (option.length > OPTION_MAX_LENGTH) {
    errors.push({ field, message: `${field} must be at most ${OPTION_MAX_LENGTH} characters.` });
    return undefined;
  }
  return option;
}

function readSku(value, errors) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const sku = typeof value === 'string' ? value.trim() : '';
  if (!SKU_PATTERN.test(sku)) {
    errors.push({
      field: 'sku',
      message: 'sku must be 1-64 characters: letters, numbers, dots, underscores or hyphens.',
    });
    return undefined;
  }
  return sku;
}

function readPriceOverride(value, errors) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const price = parseMoney(value);
  if (price === null) {
    errors.push({
      field: 'priceOverride',
      message: 'priceOverride must be null or a non-negative amount with at most 2 decimal places.',
    });
    return undefined;
  }
  return price;
}

function readQuantity(value, field, errors) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_STOCK) {
    errors.push({ field, message: `${field} must be an integer between 0 and ${MAX_STOCK}.` });
    return undefined;
  }
  return value;
}

export function validateCreateVariantBody(body) {
  const input = asObject(body);
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    errors.push({ field: 'body', message: 'body must be an object.' });
  }

  const data = omitUndefined({
    color: readOption(input.color, 'color', errors) ?? DEFAULT_COLOR,
    size: readOption(input.size, 'size', errors) ?? DEFAULT_SIZE,
    sku: readSku(input.sku, errors),
    priceOverride: readPriceOverride(input.priceOverride, errors),
    stockQuantity:
      input.stockQuantity === undefined ? 0 : readQuantity(input.stockQuantity, 'stockQuantity', errors),
    isActive: readOptionalBoolean(input.isActive, 'isActive', errors) ?? true,
  });

  return finish(errors, data);
}

export function validateUpdateVariantBody(body) {
  const input = asObject(body);
  const errors = [];

  if (Object.hasOwn(input, 'stockQuantity')) {
    errors.push({
      field: 'stockQuantity',
      message: 'Stock cannot be changed here. Use the dedicated stock endpoints.',
    });
  }

  const data = omitUndefined({
    color: readOption(input.color, 'color', errors),
    size: readOption(input.size, 'size', errors),
    sku: readSku(input.sku, errors),
    priceOverride: readPriceOverride(input.priceOverride, errors),
    isActive: readOptionalBoolean(input.isActive, 'isActive', errors),
  });

  if (errors.length === 0 && Object.keys(data).length === 0) {
    errors.push({ field: 'body', message: 'At least one field to update is required.' });
  }

  return finish(errors, data);
}

export function validateVariantStatusBody(body) {
  const input = asObject(body);
  const errors = [];

  const isActive = readOptionalBoolean(input.isActive, 'isActive', errors);
  if (isActive === undefined && errors.length === 0) {
    errors.push({ field: 'isActive', message: 'isActive is required and must be a boolean.' });
  }

  return finish(errors, { isActive });
}

export function validateVariantListQuery(query) {
  const errors = [];
  let includeDeleted = false;

  const raw = query?.includeDeleted;
  if (raw !== undefined) {
    if (raw === 'true') includeDeleted = true;
    else if (raw !== 'false') {
      errors.push({ field: 'includeDeleted', message: 'includeDeleted must be "true" or "false".' });
    }
  }

  return finish(errors, { includeDeleted });
}

// Absolute stock change. expectedQuantity makes it a compare-and-set, so a stale screen can
// never silently overwrite a newer value.
export function validateSetStockBody(body) {
  const input = asObject(body);
  const errors = [];

  const quantity = readQuantity(input.quantity, 'quantity', errors);
  const expectedQuantity = readQuantity(input.expectedQuantity, 'expectedQuantity', errors);

  return finish(errors, { quantity, expectedQuantity });
}

// Relative stock change: positive increases, negative decreases.
export function validateAdjustStockBody(body) {
  const input = asObject(body);
  const errors = [];

  let delta;
  if (!Number.isInteger(input.delta) || input.delta === 0 || Math.abs(input.delta) > MAX_STOCK) {
    errors.push({
      field: 'delta',
      message: `delta must be a non-zero integer between -${MAX_STOCK} and ${MAX_STOCK}.`,
    });
  } else {
    delta = input.delta;
  }

  return finish(errors, { delta });
}
