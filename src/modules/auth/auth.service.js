import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../../utils/password.js';
import { googleAuth } from './google.service.js';
import { createSession, revokeSessionByToken, rotateSession } from './session.service.js';

function invalidCredentials() {
  return new AppError('Invalid email or password.', 401, { code: 'INVALID_CREDENTIALS' });
}

function accountDisabled() {
  return new AppError('This account has been disabled.', 403, { code: 'ACCOUNT_DISABLED' });
}

// ---------- Customer registration ----------

export async function registerCustomer({ firstName, lastName, email, password, phone }) {
  const passwordHash = await hashPassword(password);

  try {
    return await prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName,
        lastName,
        phone,
        role: 'CUSTOMER', // always. Never taken from the request.
      },
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      throw new AppError('An account with this email already exists.', 409, {
        code: 'EMAIL_ALREADY_REGISTERED',
      });
    }
    throw error;
  }
}

// ---------- Email + password login (customer and admin share this, with a role) ----------

async function authenticateWithPassword({ email, password, role }) {
  const user = await prisma.user.findUnique({ where: { email } });

  // Always run a verification so timing doesn't reveal whether the email exists.
  const passwordOk = user?.passwordHash
    ? await verifyPassword(user.passwordHash, password)
    : await verifyAgainstDummy(password);

  // Wrong role gets the same generic error as wrong password.
  if (!user || !passwordOk || user.role !== role) {
    throw invalidCredentials();
  }
  if (!user.isActive) {
    throw accountDisabled();
  }
  return user;
}

async function completeLogin(user) {
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });
  const session = await createSession(updated);
  return { user: updated, session };
}

export async function loginWithPassword({ email, password, role }) {
  const user = await authenticateWithPassword({ email, password, role });
  return completeLogin(user);
}

// ---------- Google sign-in (customers only) ----------

function assertGoogleEligible(user) {
  if (user.role !== 'CUSTOMER') {
    throw new AppError('Google sign-in is not available for this account.', 403, {
      code: 'GOOGLE_NOT_ALLOWED',
    });
  }
  if (!user.isActive) {
    throw accountDisabled();
  }
}

async function linkGoogleToExistingUser(existing, profile) {
  assertGoogleEligible(existing);

  const alreadyLinked = await prisma.authAccount.findUnique({
    where: { userId_provider: { userId: existing.id, provider: 'GOOGLE' } },
  });
  if (alreadyLinked) {
    throw new AppError('This account is already linked to a different Google account.', 409, {
      code: 'GOOGLE_ACCOUNT_MISMATCH',
    });
  }

  // Password registrations are not email-verified (no email service yet), so someone could
  // have pre-registered a victim's email. When Google proves ownership of that mailbox for an
  // unverified account, drop the password and revoke old sessions so only the Google owner remains.
  const wasVerified = existing.emailVerifiedAt !== null;

  return prisma.$transaction(async (tx) => {
    await tx.authAccount.create({
      data: { userId: existing.id, provider: 'GOOGLE', providerAccountId: profile.sub },
    });

    if (!wasVerified) {
      await tx.refreshToken.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return tx.user.update({
      where: { id: existing.id },
      data: {
        emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
        avatarUrl: existing.avatarUrl ?? profile.picture,
        ...(wasVerified ? {} : { passwordHash: null }),
      },
    });
  });
}

function createGoogleCustomer(profile) {
  return prisma.user.create({
    data: {
      email: profile.email,
      passwordHash: null,
      firstName: profile.givenName ?? profile.email.split('@')[0],
      lastName: profile.familyName ?? '',
      avatarUrl: profile.picture,
      role: 'CUSTOMER',
      emailVerifiedAt: new Date(),
      authAccounts: {
        create: { provider: 'GOOGLE', providerAccountId: profile.sub },
      },
    },
  });
}

async function resolveGoogleUser(profile) {
  // The stable Google account ID (sub) is the primary key for the link, not the email.
  const linked = await prisma.authAccount.findUnique({
    where: {
      provider_providerAccountId: { provider: 'GOOGLE', providerAccountId: profile.sub },
    },
    include: { user: true },
  });
  if (linked) return linked.user;

  const existing = await prisma.user.findUnique({ where: { email: profile.email } });
  if (existing) return linkGoogleToExistingUser(existing, profile);

  return createGoogleCustomer(profile);
}

async function resolveGoogleUserWithRetry(profile) {
  try {
    return await resolveGoogleUser(profile);
  } catch (error) {
    // Two first-time requests racing each other: retry once and take the now-existing record.
    if (error?.code === 'P2002') return resolveGoogleUser(profile);
    throw error;
  }
}

export async function loginWithGoogle(idToken) {
  if (!env.googleClientId) {
    throw new AppError('Google sign-in is not configured.', 503, { code: 'GOOGLE_NOT_CONFIGURED' });
  }

  const profile = await googleAuth.verifyIdToken(idToken);

  if (!profile.emailVerified) {
    throw new AppError('The Google account email is not verified.', 401, {
      code: 'GOOGLE_EMAIL_NOT_VERIFIED',
    });
  }

  const user = await resolveGoogleUserWithRetry(profile);
  assertGoogleEligible(user);
  return completeLogin(user);
}

// ---------- Refresh and logout ----------

export function refreshSession(rawToken, role) {
  return rotateSession(rawToken, role);
}

export function logoutSession(rawToken, role) {
  return revokeSessionByToken(rawToken, role);
}