import { OAuth2Client } from 'google-auth-library';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';

let client;

function getClient() {
  client ??= new OAuth2Client();
  return client;
}

async function verifyIdToken(idToken) {
  try {
    // Verifies signature (Google's public keys), expiry, issuer and audience.
    const ticket = await getClient().verifyIdToken({
      idToken,
      audience: env.googleClientId,
    });
    const payload = ticket.getPayload();

    if (!payload?.sub || !payload.email) {
      throw new Error('Incomplete Google token payload.');
    }

    return {
      sub: payload.sub,
      email: payload.email.trim().toLowerCase(),
      emailVerified: payload.email_verified === true,
      givenName: payload.given_name ?? null,
      familyName: payload.family_name ?? null,
      picture: payload.picture ?? null,
    };
  } catch {
    throw new AppError('Google authentication failed.', 401, { code: 'GOOGLE_TOKEN_INVALID' });
  }
}

// Exposed as an object so tests can replace the verifier without touching the network.
export const googleAuth = { verifyIdToken };