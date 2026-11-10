import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';

export const ACCESS_TOKEN_TYPE = 'access';
export const TOKEN_ISSUER = 'paulas-ecommerce-api';

const ALLOWED_ROLES = ['CUSTOMER', 'ADMIN'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, type: ACCESS_TOKEN_TYPE },
    env.jwtAccessSecret,
    { algorithm: 'HS256', expiresIn: env.jwtAccessExpiresIn, issuer: TOKEN_ISSUER }
  );
}

function invalidToken() {
  return new AppError('Invalid access token.', 401, { code: 'TOKEN_INVALID' });
}

export function verifyAccessToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.jwtAccessSecret, {
      algorithms: ['HS256'],
      issuer: TOKEN_ISSUER,
    });
  } catch (error) {
    if (error?.name === 'TokenExpiredError') {
      throw new AppError('Access token has expired.', 401, { code: 'TOKEN_EXPIRED' });
    }
    throw invalidToken();
  }

  if (
    typeof payload !== 'object' ||
    payload.type !== ACCESS_TOKEN_TYPE ||
    typeof payload.sub !== 'string' ||
    !UUID_PATTERN.test(payload.sub) ||
    !ALLOWED_ROLES.includes(payload.role)
  ) {
    throw invalidToken();
  }

  return payload;
}

// Refresh tokens are opaque 256-bit random values. Only their SHA-256 hash is stored.
export function generateRefreshToken() {
  return randomBytes(32).toString('base64url');
}

export function hashRefreshToken(rawToken) {
  return createHash('sha256').update(rawToken).digest('hex');
}