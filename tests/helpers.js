import 'dotenv/config';
import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';

// ---- Environment must be prepared BEFORE the app is imported ----
const TEST_DATABASE_NAME = 'paulas_ecommerce_test';
const LOCAL_POSTGRES_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function failConfiguration(message) {
  throw new Error(`Unsafe test database configuration: ${message}`);
}

function normalizeHost(hostname) {
  const unbracketedHost = hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1');
  return LOCAL_POSTGRES_HOSTS.has(unbracketedHost) ? 'local-postgres' : unbracketedHost;
}

function parsePostgresUrl(variableName, value) {
  if (!value) {
    failConfiguration(`${variableName} is not set.`);
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    failConfiguration(`${variableName} must be a valid PostgreSQL connection URL.`);
  }

  if (url.protocol !== 'postgresql:') {
    failConfiguration(`${variableName} must use the postgresql:// protocol.`);
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    failConfiguration(`${variableName} contains an invalid encoded database pathname.`);
  }

  if (!pathname || pathname === '/') {
    failConfiguration(`${variableName} must include a database name.`);
  }

  const schemas = url.searchParams.getAll('schema');
  if (schemas.length > 1 || schemas[0] === '') {
    failConfiguration(`${variableName} must specify at most one non-empty schema parameter.`);
  }

  return {
    url,
    target: {
      host: normalizeHost(url.hostname),
      port: url.port || '5432',
      database: pathname.slice(1),
      schema: schemas[0] ?? 'public',
    },
  };
}

function targetsMatch(left, right) {
  return (
    left.host === right.host &&
    left.port === right.port &&
    left.database === right.database &&
    left.schema === right.schema
  );
}

const { url: parsedTestDatabaseUrl, target: testDatabaseTarget } = parsePostgresUrl(
  'TEST_DATABASE_URL',
  process.env.TEST_DATABASE_URL
);
const { target: developmentDatabaseTarget } = parsePostgresUrl('DATABASE_URL', process.env.DATABASE_URL);

if (testDatabaseTarget.host !== 'local-postgres') {
  failConfiguration('TEST_DATABASE_URL must use localhost, 127.0.0.1, or ::1.');
}
if (parsedTestDatabaseUrl.pathname !== `/${TEST_DATABASE_NAME}`) {
  failConfiguration(`TEST_DATABASE_URL must target /${TEST_DATABASE_NAME}.`);
}
if (targetsMatch(testDatabaseTarget, developmentDatabaseTarget)) {
  failConfiguration('TEST_DATABASE_URL resolves to the same host, port, database, and schema as DATABASE_URL.');
}

const testDatabaseUrl = parsedTestDatabaseUrl.href;

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = testDatabaseUrl;
process.env.DATABASE_URL = testDatabaseUrl;
process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('hex'); // throwaway, per run
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
process.env.COOKIE_SAME_SITE = 'lax';

const { default: app } = await import('../src/app.js');
export const { prisma } = await import('../src/config/prisma.js');
export const { hashPassword } = await import('../src/utils/password.js');
export const { googleAuth } = await import('../src/modules/auth/google.service.js');
const { TOKEN_ISSUER } = await import('../src/modules/auth/token.service.js');

// ---- Constants and generators ----
export const CSRF_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };
export const TEST_EMAIL_DOMAIN = 'example.test';

const RUN_ID = randomBytes(4).toString('hex');

export function uniqueEmail(prefix = 'user') {
  return `${prefix}-${RUN_ID}-${randomUUID()}@${TEST_EMAIL_DOMAIN}`;
}

// Generated per call: letters, digits and a symbol, so it passes the password policy.
export function makePassword() {
  return `Aa1-${randomBytes(9).toString('hex')}`;
}

// ---- Server and HTTP helpers ----
export async function startServer() {
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const { port } = server.address();

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
      }),
  };
}

export function api(baseUrl, method, path, { body, token, cookies, headers } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const payload = body !== undefined ? JSON.stringify(body) : undefined;

    const requestHeaders = {
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookies
        ? { Cookie: Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; ') }
        : {}),
      ...headers,
    };

    const request = http.request(url, { method, headers: requestHeaders, agent: false }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          // non-JSON body
        }

        const setCookieLines = response.headers['set-cookie'] ?? [];
        const setCookies = {};
        for (const line of setCookieLines) {
          const [pair] = line.split(';');
          const index = pair.indexOf('=');
          setCookies[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
        }

        resolve({ status: response.statusCode, body: json, setCookies, setCookieLines });
      });
    });

    request.on('error', reject);
    if (payload) request.write(payload);
    request.end();
  });
}

// ---- Data helpers ----
export async function createUser({
  role = 'CUSTOMER',
  isActive = true,
  password = makePassword(),
  email = uniqueEmail(role.toLowerCase()),
  emailVerifiedAt = null,
  withPassword = true,
} = {}) {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: withPassword ? await hashPassword(password) : null,
      firstName: 'Test',
      lastName: role,
      role,
      isActive,
      emailVerifiedAt,
    },
  });
  return { user, password };
}

export async function cleanupTestData() {
  await prisma.user.deleteMany({     where: { email: { endsWith: `@${TEST_EMAIL_DOMAIN}`, contains: `-${RUN_ID}-` } }, });
}

export function signTestAccessToken(user, { payload = {}, secret = process.env.JWT_ACCESS_SECRET } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { sub: user.id, role: user.role, type: 'access', iat: now, exp: now + 300, ...payload },
    secret,
    { algorithm: 'HS256', issuer: TOKEN_ISSUER }
  );
}
