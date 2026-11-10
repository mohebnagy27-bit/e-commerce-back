import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';

// argon2id with the OWASP-recommended minimum cost settings.
// The auth system and the admin seed both import this file, so they always agree.
const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
});

export async function hashPassword(plainPassword) {
  if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
    throw new TypeError('A non-empty password string is required.');
  }
  return argon2.hash(plainPassword, ARGON2_OPTIONS);
}

export async function verifyPassword(hash, plainPassword) {
  try {
    return await argon2.verify(hash, plainPassword);
  } catch {
    return false;
  }
}

let dummyHashPromise;

// Used when the email does not exist, so response time doesn't reveal that.
export async function verifyAgainstDummy(plainPassword) {
  dummyHashPromise ??= hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(await dummyHashPromise, plainPassword);
  return false;
}