import { env } from '../../config/env.js';

// Separate cookie name and path per role, so customer and admin sessions never mix.
const COOKIE_SCOPES = Object.freeze({
  CUSTOMER: Object.freeze({ name: 'refresh_token', path: '/api/auth' }),
  ADMIN: Object.freeze({ name: 'admin_refresh_token', path: '/api/admin/auth' }),
});

function baseOptions(role) {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: COOKIE_SCOPES[role].path,
  };
}

export function setRefreshCookie(res, role, rawToken, expiresAt) {
  res.cookie(COOKIE_SCOPES[role].name, rawToken, { ...baseOptions(role), expires: expiresAt });
}

export function clearRefreshCookie(res, role) {
  res.clearCookie(COOKIE_SCOPES[role].name, baseOptions(role));
}

export function readRefreshCookie(req, role) {
  const value = req.cookies?.[COOKIE_SCOPES[role].name];
  return typeof value === 'string' && value.length > 0 ? value : null;
}