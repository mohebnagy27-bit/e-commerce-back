import { randomUUID } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { generateRefreshToken, hashRefreshToken, signAccessToken } from './token.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function refreshLifetimeMs(role) {
  const days = role === 'ADMIN' ? env.refreshTokenDaysAdmin : env.refreshTokenDaysCustomer;
  return days * DAY_MS;
}

async function issueRefreshToken(db, user, familyId) {
  const refreshToken = generateRefreshToken();
  const refreshExpiresAt = new Date(Date.now() + refreshLifetimeMs(user.role));

  await db.refreshToken.create({
    data: {
      userId: user.id,
      familyId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshExpiresAt,
    },
  });

  return { refreshToken, refreshExpiresAt };
}

function refreshError(message, status, code) {
  return new AppError(message, status, { code });
}

export async function revokeFamily(familyId) {
  await prisma.refreshToken.updateMany({
    where: { familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function createSession(user) {
  const { refreshToken, refreshExpiresAt } = await issueRefreshToken(prisma, user, randomUUID());
  return { accessToken: signAccessToken(user), refreshToken, refreshExpiresAt };
}

export async function rotateSession(rawToken, expectedRole) {
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(rawToken) },
    include: { user: true },
  });

  if (!record || record.user.role !== expectedRole) {
    throw refreshError('Invalid refresh token.', 401, 'REFRESH_TOKEN_INVALID');
  }

  // An already-rotated token being presented again means it was copied: kill the whole chain.
  if (record.rotatedAt) {
    await revokeFamily(record.familyId);
    throw refreshError('Refresh token reuse detected. Please log in again.', 401, 'REFRESH_TOKEN_REUSED');
  }
  if (record.revokedAt) {
    throw refreshError('Refresh token has been revoked.', 401, 'REFRESH_TOKEN_REVOKED');
  }
  if (record.expiresAt <= new Date()) {
    throw refreshError('Refresh token has expired.', 401, 'REFRESH_TOKEN_EXPIRED');
  }
  if (!record.user.isActive) {
    await revokeFamily(record.familyId);
    throw refreshError('This account has been disabled.', 403, 'ACCOUNT_DISABLED');
  }

  // Atomic claim: only one concurrent request can rotate a given token.
  const issued = await prisma.$transaction(async (tx) => {
    const claimed = await tx.refreshToken.updateMany({
      where: {
        id: record.id,
        rotatedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { rotatedAt: new Date() },
    });

    if (claimed.count !== 1) return null;
    return issueRefreshToken(tx, record.user, record.familyId);
  });

  if (!issued) {
    await revokeFamily(record.familyId);
    throw refreshError('Refresh token reuse detected. Please log in again.', 401, 'REFRESH_TOKEN_REUSED');
  }

  return {
    user: record.user,
    session: { accessToken: signAccessToken(record.user), ...issued },
  };
}

export async function revokeSessionByToken(rawToken, expectedRole) {
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(rawToken) },
    include: { user: { select: { role: true } } },
  });

  if (record && record.user.role === expectedRole) {
    await revokeFamily(record.familyId);
  }
}