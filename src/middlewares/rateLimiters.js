import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

function createLimiter({ windowMs, limit }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env.nodeEnv === 'test',
    handler: (req, res, next) =>
      next(new AppError('Too many requests. Please try again later.', 429, { code: 'RATE_LIMITED' })),
  });
}

export const loginLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 10 });
export const registerLimiter = createLimiter({ windowMs: 60 * 60 * 1000, limit: 5 });
export const refreshLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 60 });
export const checkoutLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 30 });
export const contactLimiter = createLimiter({ windowMs: 60 * 60 * 1000, limit: 10 });
