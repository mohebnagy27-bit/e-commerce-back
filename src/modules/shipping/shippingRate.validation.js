import { findGovernorateByCode } from '../../config/governorates.js';
import { parseMoney } from '../../utils/money.js';
import { asObject, finish, readOptionalBoolean } from '../../utils/validation.js';

// Only codes from the fixed list of 27 governorates are accepted. Free text is rejected.
function readGovernorate(value, errors) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push({ field: 'governorateCode', message: 'governorateCode is required.' });
    return undefined;
  }
  const governorate = findGovernorateByCode(value.trim().toLowerCase());
  if (!governorate) {
    errors.push({
      field: 'governorateCode',
      message: 'governorateCode must be one of the 27 supported Egyptian governorate codes.',
    });
  }
  return governorate;
}

function readCost(value, errors) {
  const cost = parseMoney(value);
  if (cost === null) {
    errors.push({
      field: 'cost',
      message: 'cost must be a non-negative amount with at most 2 decimal places.',
    });
  }
  return cost ?? undefined;
}

export function normalizeGovernorateParam(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function validateCreateShippingRateBody(body) {
  const input = asObject(body);
  const errors = [];

  const governorate = readGovernorate(input.governorateCode, errors);
  const cost = readCost(input.cost, errors);
  const isActive = readOptionalBoolean(input.isActive, 'isActive', errors) ?? true;

  return finish(errors, { governorate, cost, isActive });
}

export function validateUpdateShippingRateBody(body) {
  const input = asObject(body);
  const errors = [];

  const changes = {};
  if (Object.hasOwn(input, 'governorateCode')) {
    changes.governorate = readGovernorate(input.governorateCode, errors);
  }
  if (Object.hasOwn(input, 'cost')) {
    changes.cost = readCost(input.cost, errors);
  }
  const isActive = readOptionalBoolean(input.isActive, 'isActive', errors);
  if (isActive !== undefined) changes.isActive = isActive;

  if (errors.length === 0 && changes.cost === undefined && changes.isActive === undefined) {
    errors.push({ field: 'body', message: 'Provide cost and/or isActive to update.' });
  }

  return finish(errors, changes);
}

export function validateShippingStatusBody(body) {
  const input = asObject(body);
  const errors = [];

  const isActive = readOptionalBoolean(input.isActive, 'isActive', errors);
  if (isActive === undefined && errors.length === 0) {
    errors.push({ field: 'isActive', message: 'isActive is required and must be a boolean.' });
  }

  return finish(errors, { isActive });
}