import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../modules/auth/token.service.js';

export async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header || !/^Bearer\s+\S+$/i.test(header)) {
      throw new AppError('Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    }

    const payload = verifyAccessToken(header.replace(/^Bearer\s+/i, '').trim());

    // Always reload the user: deactivation and role changes take effect immediately,
    // and authorization uses the database role, never the token's claim.
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatarUrl: true,
        role: true,
        isActive: true,
        emailVerifiedAt: true,
        createdAt: true,
      },
    });

    if (!user) {
      throw new AppError('Invalid access token.', 401, { code: 'TOKEN_INVALID' });
    }
    if (!user.isActive) {
      throw new AppError('This account has been disabled.', 403, { code: 'ACCOUNT_DISABLED' });
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}