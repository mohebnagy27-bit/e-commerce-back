import { allowedOrigins } from '../config/cors.js';
import { AppError } from '../utils/AppError.js';

// For routes that rely on the refresh cookie. A cross-site attacker cannot send this
// custom header (it forces a CORS preflight that only FRONTEND_URL passes).
export function csrfGuard(req, res, next) {
  const origin = req.headers.origin;

  if (origin && !allowedOrigins.includes(origin)) {
    return next(new AppError('Request origin is not allowed.', 403, { code: 'ORIGIN_NOT_ALLOWED' }));
  }
  if (req.headers['x-requested-with'] !== 'XMLHttpRequest') {
    return next(
      new AppError('Missing required request header.', 403, { code: 'CSRF_HEADER_REQUIRED' })
    );
  }
  return next();
}