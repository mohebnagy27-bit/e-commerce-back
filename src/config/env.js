import 'dotenv/config';

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

function readJwtSecret() {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_ACCESS_SECRET must be set to a random string of at least 32 characters.');
  }
  return secret;
}

function readDuration(name, fallback) {
  const value = process.env[name]?.trim() || fallback;
  if (!/^\d+[smhd]$/.test(value)) {
    throw new Error(`${name} must be a number followed by s, m, h or d (for example 15m).`);
  }
  return value;
}

function readPositiveInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

function readBoolean(name, fallback) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`${name} must be "true" or "false".`);
}

function readSameSite() {
  const value = (process.env.COOKIE_SAME_SITE || 'lax').trim().toLowerCase();
  if (!['lax', 'strict', 'none'].includes(value)) {
    throw new Error('COOKIE_SAME_SITE must be "lax", "strict" or "none".');
  }
  return value;
}

function readTrustProxy() {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw) return false;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 0) {
    throw new Error('TRUST_PROXY must be the number of proxy hops (0 disables it).');
  }
  return hops > 0 ? hops : false;
}

function readGoogleClientId() {
  const value = process.env.GOOGLE_CLIENT_ID?.trim();
  // Keep the documented example value from accidentally masquerading as setup.
  return value && value !== 'YOUR_GOOGLE_OAUTH_CLIENT_ID' ? value : undefined;
}

const cookieSecure = readBoolean('COOKIE_SECURE', isProduction);
const cookieSameSite = readSameSite();

if (cookieSameSite === 'none' && !cookieSecure) {
  throw new Error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true.');
}
if (isProduction && !cookieSecure) {
  throw new Error('COOKIE_SECURE must be true in production.');
}

export const env = Object.freeze({
  nodeEnv,
  isProduction,
  port: Number(process.env.PORT) || 5000,
  databaseUrl: process.env.DATABASE_URL,
  frontendUrl: process.env.FRONTEND_URL,

  jwtAccessSecret: readJwtSecret(),
  jwtAccessExpiresIn: readDuration('JWT_ACCESS_EXPIRES_IN', '15m'),
  refreshTokenDaysCustomer: readPositiveInt('REFRESH_TOKEN_EXPIRES_DAYS_CUSTOMER', 30),
  refreshTokenDaysAdmin: readPositiveInt('REFRESH_TOKEN_EXPIRES_DAYS_ADMIN', 7),
  googleClientId: readGoogleClientId(),

  cookieSecure,
  cookieSameSite,
  trustProxy: readTrustProxy(),
});

if (!env.frontendUrl) {
  if (isProduction) throw new Error('FRONTEND_URL must be set in production.');
  console.warn(
    '[config] FRONTEND_URL is not set. Cross-origin requests will be rejected by CORS.'
  );
}

if (isProduction && !env.databaseUrl) {
  throw new Error('DATABASE_URL must be set in production.');
}

if (!env.googleClientId && nodeEnv !== 'test') {
  console.warn('[config] GOOGLE_CLIENT_ID is not set. Google sign-in is disabled.');
}
