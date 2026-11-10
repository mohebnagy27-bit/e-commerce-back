// Matches Decimal(10,2): up to 8 integer digits and at most 2 decimal places.
const MONEY_PATTERN = /^\d{1,8}(?:\.\d{1,2})?$/;

// Returns a normalized string such as "45.50", or null when the value is not a valid
// non-negative monetary amount. Never uses floating-point arithmetic.
export function parseMoney(value) {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  if (typeof text !== 'string') return null;

  const trimmed = text.trim();
  if (!MONEY_PATTERN.test(trimmed)) return null;

  const [whole, fraction = ''] = trimmed.split('.');
  return `${whole.replace(/^0+(?=\d)/, '')}.${fraction.padEnd(2, '0')}`;
}

export function formatMoney(value) {
  return typeof value?.toFixed === 'function' ? value.toFixed(2) : Number(value).toFixed(2);
}