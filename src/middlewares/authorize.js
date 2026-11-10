import { AppError } from '../utils/AppError.js';

export function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, { code: 'AUTH_REQUIRED' }));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError('You do not have permission to perform this action.', 403, { code: 'FORBIDDEN' })
      );
    }
    return next();
  };
}

export const requireCustomer = authorize('CUSTOMER');
export const requireAdmin = authorize('ADMIN');
export const requireAnyRole = authorize('CUSTOMER', 'ADMIN');