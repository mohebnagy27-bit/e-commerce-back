/**
 * Initial ADMIN seed. This script creates ONLY the first admin account.
 * It seeds no shipping rates, categories, products or any other business data.
 *
 * Environment variables (never commit real values):
 *   ADMIN_EMAIL, ADMIN_PASSWORD (min 12 characters), ADMIN_FIRST_NAME, ADMIN_LAST_NAME
 *
 * Behavior:
 *   - None of the variables set        -> skips quietly (safe for `prisma migrate reset`).
 *   - Only some of the variables set   -> stops with an error listing what is missing.
 *   - Email already belongs to ADMIN   -> does nothing.
 *   - Email belongs to any other user  -> stops with an error. Never modifies or promotes the account.
 *   - Email not found                  -> hashes the password and creates the ADMIN account.
 *   - Safe to run more than once.
 *
 * Password hashing uses src/utils/password.js (argon2id), the same module the login system
 * uses, so seeded admins can always log in through POST /api/admin/auth/login. The authentication phase must
 * provide src/utils/password.js exporting `hashPassword(plainPassword)`, so that the
 * seed and the login system use exactly the same algorithm. Until that file exists,
 * the seed stops before creating anything.
 *
 * Run later with:  npm run prisma:seed
 * Requires a migrated database and a generated Prisma client.
 */
import 'dotenv/config';
import { hashPassword } from '../src/utils/password.js';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const REQUIRED_ENV = ['ADMIN_EMAIL', 'ADMIN_PASSWORD', 'ADMIN_FIRST_NAME', 'ADMIN_LAST_NAME'];
const MIN_PASSWORD_LENGTH = 12;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class SeedError extends Error {}

function readAdminConfig() {
  const raw = Object.fromEntries(REQUIRED_ENV.map((key) => [key, process.env[key] ?? '']));
  const provided = REQUIRED_ENV.filter((key) => raw[key].trim() !== '');

  if (provided.length === 0) {
    return null;
  }

  const missing = REQUIRED_ENV.filter((key) => raw[key].trim() === '');
  if (missing.length > 0) {
    throw new SeedError(`Incomplete admin configuration. Missing: ${missing.join(', ')}.`);
  }

  const email = raw.ADMIN_EMAIL.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    throw new SeedError('ADMIN_EMAIL is not a valid email address.');
  }

  if (raw.ADMIN_PASSWORD.length < MIN_PASSWORD_LENGTH) {
    throw new SeedError(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
  }

  return {
    email,
    password: raw.ADMIN_PASSWORD,
    firstName: raw.ADMIN_FIRST_NAME.trim(),
    lastName: raw.ADMIN_LAST_NAME.trim(),
  };
}


function handleExistingUser(user) {
  if (user.role === 'ADMIN') {
    console.log('[seed] An ADMIN account with this email already exists. Nothing to do.');
    return;
  }

  throw new SeedError(
    'This email already belongs to a non-admin account. The seed never modifies or promotes ' +
      'existing accounts. Use a different ADMIN_EMAIL.'
  );
}

async function findUserByEmail(email) {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true },
  });
}

async function seedAdmin() {
  const config = readAdminConfig();

  if (!config) {
    console.log('[seed] No ADMIN_* variables set. Skipping admin creation.');
    return;
  }

  const existing = await findUserByEmail(config.email);
  if (existing) {
    handleExistingUser(existing);
    return;
  }

  const passwordHash = await hashPassword(config.password);

  if (typeof passwordHash !== 'string' || passwordHash.length === 0) {
    throw new SeedError('hashPassword must return a non-empty string.');
  }

  try {
    await prisma.user.create({
      data: {
        email: config.email,
        passwordHash,
        firstName: config.firstName,
        lastName: config.lastName,
        role: 'ADMIN',
        isActive: true,
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    console.log('[seed] ADMIN account created.');
  } catch (error) {
    // Another run created the same email in the meantime: apply the same rules.
    if (error?.code === 'P2002') {
      const concurrent = await findUserByEmail(config.email);
      if (concurrent) {
        handleExistingUser(concurrent);
        return;
      }
    }
    throw error;
  }
}

seedAdmin()
  .catch((error) => {
    console.error(`[seed] Failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });