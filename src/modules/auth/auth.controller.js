import { AppError } from '../../utils/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import * as authService from './auth.service.js';
import { toSafeUser } from './auth.serializer.js';
import { validateGoogleBody, validateLoginBody, validateRegisterBody } from './auth.validation.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refreshCookie.js';

function sendSession(res, role, { user, session }, message) {
  setRefreshCookie(res, role, session.refreshToken, session.refreshExpiresAt);
  res.status(200).json({
    success: true,
    message,
    data: { user: toSafeUser(user), accessToken: session.accessToken },
  });
}

export const register = asyncHandler(async (req, res) => {
  const input = validateRegisterBody(req.body);
  const user = await authService.registerCustomer(input);

  res.status(201).json({
    success: true,
    message: 'Account created successfully.',
    data: { user: toSafeUser(user) },
  });
});

export const googleLogin = asyncHandler(async (req, res) => {
  const { idToken } = validateGoogleBody(req.body);
  const result = await authService.loginWithGoogle(idToken);
  sendSession(res, 'CUSTOMER', result, 'Logged in successfully.');
});

// Customer and admin routes share the same handlers; only the role differs.
export function createRoleHandlers(role) {
  return {
    login: asyncHandler(async (req, res) => {
      const { email, password } = validateLoginBody(req.body);
      const result = await authService.loginWithPassword({ email, password, role });
      sendSession(res, role, result, 'Logged in successfully.');
    }),

    refresh: asyncHandler(async (req, res) => {
      const rawToken = readRefreshCookie(req, role);
      if (!rawToken) {
        throw new AppError('Refresh token is missing.', 401, { code: 'REFRESH_TOKEN_MISSING' });
      }

      try {
        const result = await authService.refreshSession(rawToken, role);
        sendSession(res, role, result, 'Token refreshed.');
      } catch (error) {
        if (error instanceof AppError) clearRefreshCookie(res, role);
        throw error;
      }
    }),

    logout: asyncHandler(async (req, res) => {
      const rawToken = readRefreshCookie(req, role);
      if (rawToken) await authService.logoutSession(rawToken, role);

      clearRefreshCookie(res, role);
      res.status(200).json({ success: true, message: 'Logged out.' });
    }),

    me: (req, res) => {
      res.status(200).json({ success: true, data: { user: toSafeUser(req.user) } });
    },
  };
}