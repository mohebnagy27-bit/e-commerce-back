import { AppError } from '../../utils/AppError.js';

const DAY = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function invalid(message) {
  throw new AppError('Validation failed.', 400, { code: 'VALIDATION_ERROR', details: [{ field: 'query', message }] });
}

function parseDate(value, field) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) invalid(`${field} must be YYYY-MM-DD.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) invalid(`${field} must be a valid calendar date.`);
  return date;
}

function addDays(date, days) { return new Date(date.valueOf() + days * DAY); }

function readRange(query, { fromKey = 'from', toKey = 'to', defaults = false } = {}) {
  const today = new Date();
  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const from = query?.[fromKey] === undefined && defaults ? addDays(todayUtc, -29) : parseDate(query?.[fromKey], fromKey);
  const to = query?.[toKey] === undefined && defaults ? todayUtc : parseDate(query?.[toKey], toKey);
  if (to < from) invalid(`${toKey} must be on or after ${fromKey}.`);
  return { from, to, endExclusive: addDays(to, 1) };
}

export function validateDashboardQuery(query) {
  const range = readRange(query, { defaults: true });
  const interval = query?.interval ?? 'day';
  if (interval !== 'day' && interval !== 'month') invalid('interval must be day or month.');
  const days = (range.endExclusive - range.from) / DAY;
  if (interval === 'day' && days > 366) invalid('daily ranges may not exceed 366 days.');
  if (interval === 'month' && days > 3660) invalid('monthly ranges may not exceed 3660 days.');
  return { ...range, interval };
}

export function validateComparisonQuery(query) {
  return {
    current: readRange(query, { fromKey: 'from', toKey: 'to' }),
    comparison: readRange(query, { fromKey: 'compareFrom', toKey: 'compareTo' }),
  };
}
