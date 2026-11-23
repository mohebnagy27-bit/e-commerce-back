import { afterEach, after, before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  CSRF_HEADERS,
  api,
  cleanupTestData,
  createUser,
  googleAuth,
  makePassword,
  prisma,
  signTestAccessToken,
  startServer,
  uniqueEmail,
} from './helpers.js';
import { AppError } from '../src/utils/AppError.js';

describe('Authentication & authorization', () => {
  let server;

  before(async () => {
    server = await startServer();
  });

  after(async () => {
    await cleanupTestData();
    await server.close();
    await prisma.$disconnect();
  });

  afterEach(() => {
    mock.restoreAll();
  });

  const call = (method, path, options) => api(server.baseUrl, method, path, options);

  const loginCustomer = (email, password) =>
    call('POST', '/api/auth/login', { body: { email, password } });

  const loginAdmin = (email, password) =>
    call('POST', '/api/admin/auth/login', { body: { email, password } });

  const refreshCustomer = (token, headers = CSRF_HEADERS) =>
    call('POST', '/api/auth/refresh', { cookies: { refresh_token: token }, headers });

  async function customerSession() {
    const { user, password } = await createUser();
    const res = await loginCustomer(user.email, password);
    assert.equal(res.status, 200);
    return {
      user,
      password,
      accessToken: res.body.data.accessToken,
      refreshToken: res.setCookies.refresh_token,
    };
  }

  const googleProfile = (overrides = {}) => ({
    sub: `google-${randomUUID()}`,
    email: uniqueEmail('google'),
    emailVerified: true,
    givenName: 'Gina',
    familyName: 'Google',
    picture: null,
    ...overrides,
  });

  const mockGoogle = (profile) =>
    mock.method(googleAuth, 'verifyIdToken', async () => profile);

  // ---------------------------------------------------------------- registration
  describe('customer registration', () => {
    it('registers a customer without exposing the password hash', async () => {
      const email = uniqueEmail('register');
      const password = makePassword();

      const res = await call('POST', '/api/auth/register', {
        body: { firstName: 'Mona', lastName: 'Ali', email, password, phone: '01012345678' },
      });

      assert.equal(res.status, 201);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.user.email, email);
      assert.equal(res.body.data.user.role, 'CUSTOMER');
      assert.equal(res.body.data.user.passwordHash, undefined);
      assert.ok(!JSON.stringify(res.body).includes('argon2'));

      const stored = await prisma.user.findUnique({ where: { email } });
      assert.notEqual(stored.passwordHash, password);
      assert.ok(stored.passwordHash.startsWith('$argon2id$'));
    });

    it('rejects duplicate emails, ignoring letter case', async () => {
      const email = uniqueEmail('duplicate');
      const body = { firstName: 'A', lastName: 'B', email, password: makePassword() };

      assert.equal((await call('POST', '/api/auth/register', { body })).status, 201);

      const second = await call('POST', '/api/auth/register', {
        body: { ...body, email: email.toUpperCase() },
      });
      assert.equal(second.status, 409);
      assert.equal(second.body.code, 'EMAIL_ALREADY_REGISTERED');
    });

    it('validates required fields, email format and password strength', async () => {
      const missing = await call('POST', '/api/auth/register', { body: {} });
      assert.equal(missing.status, 400);
      assert.equal(missing.body.code, 'VALIDATION_ERROR');

      const badEmail = await call('POST', '/api/auth/register', {
        body: { firstName: 'A', lastName: 'B', email: 'not-an-email', password: makePassword() },
      });
      assert.equal(badEmail.status, 400);

      const weak = await call('POST', '/api/auth/register', {
        body: { firstName: 'A', lastName: 'B', email: uniqueEmail('weak'), password: 'short1' },
      });
      assert.equal(weak.status, 400);

      const noDigit = await call('POST', '/api/auth/register', {
        body: { firstName: 'A', lastName: 'B', email: uniqueEmail('weak'), password: 'onlyletterspassword' },
      });
      assert.equal(noDigit.status, 400);
    });

    it('ignores a role sent in the request (privilege escalation attempt)', async () => {
      const email = uniqueEmail('escalate');

      const res = await call('POST', '/api/auth/register', {
        body: {
          firstName: 'Eve',
          lastName: 'Attacker',
          email,
          password: makePassword(),
          role: 'ADMIN',
          isActive: true,
        },
      });

      assert.equal(res.status, 201);
      assert.equal(res.body.data.user.role, 'CUSTOMER');
      assert.equal((await prisma.user.findUnique({ where: { email } })).role, 'CUSTOMER');
    });
  });

  // ---------------------------------------------------------------- customer login
  describe('customer login', () => {
    it('logs in, returns an access token, sets an HttpOnly refresh cookie and updates lastLoginAt', async () => {
      const { user, password } = await createUser();

      const res = await loginCustomer(user.email, password);

      assert.equal(res.status, 200);
      assert.ok(res.body.data.accessToken);
      assert.equal(res.body.data.user.id, user.id);
      assert.equal(res.body.data.user.passwordHash, undefined);

      const cookieLine = res.setCookieLines.find((line) => line.startsWith('refresh_token='));
      assert.ok(cookieLine, 'refresh cookie must be set');
      assert.match(cookieLine, /HttpOnly/i);
      assert.match(cookieLine, /Path=\/api\/auth/);

      const updated = await prisma.user.findUnique({ where: { id: user.id } });
      assert.ok(updated.lastLoginAt);
    });

    it('rejects a wrong password with the same generic error as an unknown email', async () => {
      const { user } = await createUser();

      const wrongPassword = await loginCustomer(user.email, makePassword());
      const unknownEmail = await loginCustomer(uniqueEmail('nobody'), makePassword());

      assert.equal(wrongPassword.status, 401);
      assert.equal(unknownEmail.status, 401);
      assert.equal(wrongPassword.body.message, unknownEmail.body.message);
      assert.equal(wrongPassword.body.code, 'INVALID_CREDENTIALS');
    });

    it('rejects inactive accounts', async () => {
      const { user, password } = await createUser({ isActive: false });

      const res = await loginCustomer(user.email, password);

      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'ACCOUNT_DISABLED');
      assert.equal(res.setCookies.refresh_token, undefined);
    });

    it('does not let an admin log in through the customer route', async () => {
      const { user, password } = await createUser({ role: 'ADMIN' });

      const res = await loginCustomer(user.email, password);

      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'INVALID_CREDENTIALS');
    });
  });

  // ---------------------------------------------------------------- admin login
  describe('admin login', () => {
    it('logs an admin in and scopes the refresh cookie to the admin path', async () => {
      const { user, password } = await createUser({ role: 'ADMIN' });

      const res = await loginAdmin(user.email, password);

      assert.equal(res.status, 200);
      assert.equal(res.body.data.user.role, 'ADMIN');

      const cookieLine = res.setCookieLines.find((line) => line.startsWith('admin_refresh_token='));
      assert.ok(cookieLine);
      assert.match(cookieLine, /HttpOnly/i);
      assert.match(cookieLine, /Path=\/api\/admin\/auth/);
    });

    it('rejects a customer attempting admin login', async () => {
      const { user, password } = await createUser();

      const res = await loginAdmin(user.email, password);

      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'INVALID_CREDENTIALS');
      assert.equal(res.setCookies.admin_refresh_token, undefined);
    });

    it('rejects inactive admins', async () => {
      const { user, password } = await createUser({ role: 'ADMIN', isActive: false });

      const res = await loginAdmin(user.email, password);

      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'ACCOUNT_DISABLED');
    });
  });

  // ---------------------------------------------------------------- access tokens
  describe('access token authorization', () => {
    it('rejects a missing token', async () => {
      const res = await call('GET', '/api/auth/me');
      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'AUTH_REQUIRED');
    });

    it('rejects an invalid token and a token signed with another secret', async () => {
      const { user } = await createUser();

      const garbage = await call('GET', '/api/auth/me', { token: 'not.a.token' });
      assert.equal(garbage.status, 401);
      assert.equal(garbage.body.code, 'TOKEN_INVALID');

      const wrongSecret = await call('GET', '/api/auth/me', {
        token: signTestAccessToken(user, { secret: 'x'.repeat(48) }),
      });
      assert.equal(wrongSecret.status, 401);
    });

    it('rejects a token of the wrong type', async () => {
      const { user } = await createUser();
      const res = await call('GET', '/api/auth/me', {
        token: signTestAccessToken(user, { payload: { type: 'refresh' } }),
      });
      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'TOKEN_INVALID');
    });

    it('rejects an expired token', async () => {
      const { user } = await createUser();
      const now = Math.floor(Date.now() / 1000);

      const res = await call('GET', '/api/auth/me', {
        token: signTestAccessToken(user, { payload: { iat: now - 600, exp: now - 300 } }),
      });

      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'TOKEN_EXPIRED');
    });

    it('returns the current customer for GET /api/auth/me', async () => {
      const { user, accessToken } = await customerSession();

      const res = await call('GET', '/api/auth/me', { token: accessToken });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.user.id, user.id);
      assert.equal(res.body.data.user.passwordHash, undefined);
    });

    it('rejects a customer token on admin-only routes and an admin token on customer routes', async () => {
      const customer = await customerSession();
      const { user: adminUser, password } = await createUser({ role: 'ADMIN' });
      const adminLogin = await loginAdmin(adminUser.email, password);
      const adminToken = adminLogin.body.data.accessToken;

      const customerOnAdmin = await call('GET', '/api/admin/auth/me', { token: customer.accessToken });
      assert.equal(customerOnAdmin.status, 403);
      assert.equal(customerOnAdmin.body.code, 'FORBIDDEN');

      const adminOnAdmin = await call('GET', '/api/admin/auth/me', { token: adminToken });
      assert.equal(adminOnAdmin.status, 200);
      assert.equal(adminOnAdmin.body.data.user.role, 'ADMIN');

      const adminOnCustomer = await call('GET', '/api/auth/me', { token: adminToken });
      assert.equal(adminOnCustomer.status, 403);
    });

    it('rejects a valid token once the account is deactivated', async () => {
      const { user, accessToken } = await customerSession();
      await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });

      const res = await call('GET', '/api/auth/me', { token: accessToken });

      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'ACCOUNT_DISABLED');
    });

    it('uses the database role, not the role claimed inside the token', async () => {
      const { user } = await createUser();
      const forged = signTestAccessToken(user, { payload: { role: 'ADMIN' } });

      const res = await call('GET', '/api/admin/auth/me', { token: forged });

      assert.equal(res.status, 403);
    });
  });

  // ---------------------------------------------------------------- refresh tokens
  describe('refresh tokens', () => {
    it('stores only a hash of the refresh token', async () => {
      const { user, refreshToken } = await customerSession();

      const byRaw = await prisma.refreshToken.findUnique({ where: { tokenHash: refreshToken } });
      assert.equal(byRaw, null);
      assert.equal(await prisma.refreshToken.count({ where: { userId: user.id } }), 1);
    });

    it('refreshes successfully and rotates the token', async () => {
      const { refreshToken } = await customerSession();

      const res = await refreshCustomer(refreshToken);

      assert.equal(res.status, 200);
      assert.ok(res.body.data.accessToken);
      assert.ok(res.setCookies.refresh_token);
      assert.notEqual(res.setCookies.refresh_token, refreshToken);
    });

    it('detects reuse of an old refresh token and revokes the whole chain', async () => {
      const { refreshToken: first } = await customerSession();

      const rotated = await refreshCustomer(first);
      assert.equal(rotated.status, 200);
      const second = rotated.setCookies.refresh_token;

      const reuse = await refreshCustomer(first);
      assert.equal(reuse.status, 401);
      assert.equal(reuse.body.code, 'REFRESH_TOKEN_REUSED');

      const afterReuse = await refreshCustomer(second);
      assert.equal(afterReuse.status, 401);
      assert.equal(afterReuse.body.code, 'REFRESH_TOKEN_REVOKED');
    });

    it('revokes the refresh token on logout and clears the cookie', async () => {
      const { refreshToken } = await customerSession();

      const logout = await call('POST', '/api/auth/logout', {
        cookies: { refresh_token: refreshToken },
        headers: CSRF_HEADERS,
      });
      assert.equal(logout.status, 200);
      assert.equal(logout.setCookies.refresh_token, '');

      const after = await refreshCustomer(refreshToken);
      assert.equal(after.status, 401);
      assert.equal(after.body.code, 'REFRESH_TOKEN_REVOKED');
    });

    it('rejects an expired refresh token', async () => {
      const { user, refreshToken } = await customerSession();
      const createdAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
      await prisma.refreshToken.updateMany({
        where: { userId: user.id },
        // Keep the database invariant (expires_at > created_at) true while
        // arranging a record that is expired at request time.
        data: { createdAt, expiresAt: new Date(Date.now() - 1000) },
      });

      const res = await refreshCustomer(refreshToken);

      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'REFRESH_TOKEN_EXPIRED');
    });

    it('rejects refresh without a cookie, without the CSRF header, and from a foreign origin', async () => {
      const { refreshToken } = await customerSession();

      const noCookie = await call('POST', '/api/auth/refresh', { headers: CSRF_HEADERS });
      assert.equal(noCookie.status, 401);
      assert.equal(noCookie.body.code, 'REFRESH_TOKEN_MISSING');

      const noHeader = await refreshCustomer(refreshToken, {});
      assert.equal(noHeader.status, 403);
      assert.equal(noHeader.body.code, 'CSRF_HEADER_REQUIRED');

      const badOrigin = await refreshCustomer(refreshToken, {
        ...CSRF_HEADERS,
        Origin: 'https://evil.example',
      });
      assert.equal(badOrigin.status, 403);
      assert.equal(badOrigin.body.code, 'ORIGIN_NOT_ALLOWED');
    });

    it('does not accept a customer refresh token on the admin refresh route', async () => {
      const { refreshToken } = await customerSession();

      const res = await call('POST', '/api/admin/auth/refresh', {
        cookies: { admin_refresh_token: refreshToken },
        headers: CSRF_HEADERS,
      });

      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'REFRESH_TOKEN_INVALID');
    });

    it('refuses to refresh for a deactivated account', async () => {
      const { user, refreshToken } = await customerSession();
      await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });

      const res = await refreshCustomer(refreshToken);

      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'ACCOUNT_DISABLED');
    });

    it('supports the admin refresh and logout flow', async () => {
      const { user, password } = await createUser({ role: 'ADMIN' });
      const login = await loginAdmin(user.email, password);
      const token = login.setCookies.admin_refresh_token;

      const refreshed = await call('POST', '/api/admin/auth/refresh', {
        cookies: { admin_refresh_token: token },
        headers: CSRF_HEADERS,
      });
      assert.equal(refreshed.status, 200);

      const logout = await call('POST', '/api/admin/auth/logout', {
        cookies: { admin_refresh_token: refreshed.setCookies.admin_refresh_token },
        headers: CSRF_HEADERS,
      });
      assert.equal(logout.status, 200);
    });
  });

  // ---------------------------------------------------------------- Google
  describe('Google sign-in', () => {
    it('rejects an invalid Google token', async () => {
      mock.method(googleAuth, 'verifyIdToken', async () => {
        throw new AppError('Google authentication failed.', 401, { code: 'GOOGLE_TOKEN_INVALID' });
      });

      const res = await call('POST', '/api/auth/google', { body: { idToken: 'bad-token' } });

      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'GOOGLE_TOKEN_INVALID');
    });

    it('requires an idToken in the request body', async () => {
      const res = await call('POST', '/api/auth/google', { body: {} });
      assert.equal(res.status, 400);
    });

    it('rejects a Google account whose email is not verified', async () => {
      mockGoogle(googleProfile({ emailVerified: false }));

      const res = await call('POST', '/api/auth/google', { body: { idToken: 'x' } });

      assert.equal(res.status, 401);
      assert.equal(res.body.code, 'GOOGLE_EMAIL_NOT_VERIFIED');
    });

    it('creates a CUSTOMER for a new Google account and reuses it on the next login', async () => {
      const profile = googleProfile();
      mockGoogle(profile);

      const first = await call('POST', '/api/auth/google', { body: { idToken: 'x', role: 'ADMIN' } });

      assert.equal(first.status, 200);
      assert.equal(first.body.data.user.role, 'CUSTOMER');
      assert.ok(first.setCookies.refresh_token);

      const stored = await prisma.user.findUnique({
        where: { email: profile.email },
        include: { authAccounts: true },
      });
      assert.equal(stored.passwordHash, null);
      assert.equal(stored.authAccounts.length, 1);
      assert.ok(stored.emailVerifiedAt);

      const second = await call('POST', '/api/auth/google', { body: { idToken: 'x' } });
      assert.equal(second.status, 200);
      assert.equal(second.body.data.user.id, first.body.data.user.id);
    });

    it('links an unverified password account, removing its password and old sessions', async () => {
      const { user, password } = await createUser();
      const oldSession = await loginCustomer(user.email, password);
      const oldRefresh = oldSession.setCookies.refresh_token;

      mockGoogle(googleProfile({ email: user.email }));
      const res = await call('POST', '/api/auth/google', { body: { idToken: 'x' } });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.user.id, user.id);

      const stored = await prisma.user.findUnique({ where: { id: user.id } });
      assert.equal(stored.passwordHash, null);
      assert.ok(stored.emailVerifiedAt);

      assert.equal((await loginCustomer(user.email, password)).status, 401);
      assert.equal((await refreshCustomer(oldRefresh)).status, 401);
    });

    it('keeps the password of an already verified account when linking Google', async () => {
      const { user, password } = await createUser({ emailVerifiedAt: new Date() });

      mockGoogle(googleProfile({ email: user.email }));
      const res = await call('POST', '/api/auth/google', { body: { idToken: 'x' } });

      assert.equal(res.status, 200);
      assert.equal((await loginCustomer(user.email, password)).status, 200);
    });

    it('never authenticates an ADMIN through Google and never links it', async () => {
      const { user } = await createUser({ role: 'ADMIN' });

      mockGoogle(googleProfile({ email: user.email }));
      const res = await call('POST', '/api/auth/google', { body: { idToken: 'x' } });

      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'GOOGLE_NOT_ALLOWED');
      assert.equal(res.setCookies.refresh_token, undefined);
      assert.equal(await prisma.authAccount.count({ where: { userId: user.id } }), 0);
    });

    it('rejects Google sign-in for a deactivated customer', async () => {
      const { user } = await createUser({ isActive: false });

      mockGoogle(googleProfile({ email: user.email }));
      const res = await call('POST', '/api/auth/google', { body: { idToken: 'x' } });

      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'ACCOUNT_DISABLED');
    });
  });
});
