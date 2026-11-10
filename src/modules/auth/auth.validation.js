import { AppError } from '../../utils/AppError.js';

const MAX_NAME_LENGTH = 50;
const MAX_EMAIL_LENGTH = 254;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const MAX_ID_TOKEN_LENGTH = 4096;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9\s\-()]{7,20}$/;

function asObject(body) {
  return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

function finish(errors, data) {
  if (errors.length > 0) {
    throw new AppError('Validation failed.', 400, { code: 'VALIDATION_ERROR', details: errors });
  }
  return data;
}

function collectName(value, field, errors) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push({ field, message: `${field} is required.` });
    return '';
  }
  const name = value.trim();
  if (name.length > MAX_NAME_LENGTH) {
    errors.push({ field, message: `${field} must be at most ${MAX_NAME_LENGTH} characters.` });
  }
  return name;
}

function collectEmail(value, errors) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push({ field: 'email', message: 'email is required.' });
    return '';
  }
  const email = value.trim().toLowerCase();
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    errors.push({ field: 'email', message: 'email must be a valid email address.' });
  }
  return email;
}

function collectNewPassword(value, email, errors) {
  if (typeof value !== 'string' || value.length === 0) {
    errors.push({ field: 'password', message: 'password is required.' });
    return '';
  }
  if (value.length < MIN_PASSWORD_LENGTH) {
    errors.push({ field: 'password', message: `password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
  } else if (value.length > MAX_PASSWORD_LENGTH) {
    errors.push({ field: 'password', message: `password must be at most ${MAX_PASSWORD_LENGTH} characters.` });
  } else if (!/\p{L}/u.test(value) || !/\p{N}/u.test(value)) {
    errors.push({ field: 'password', message: 'password must contain at least one letter and one number.' });
  } else if (value.toLowerCase() === email) {
    errors.push({ field: 'password', message: 'password must not be the same as the email.' });
  }
  return value;
}

function collectPhone(value, errors) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    errors.push({ field: 'phone', message: 'phone must be a string.' });
    return null;
  }
  const phone = value.trim();
  if (phone === '') return null;
  if (!PHONE_PATTERN.test(phone)) {
    errors.push({ field: 'phone', message: 'phone must be a valid phone number.' });
  }
  return phone;
}

// Only whitelisted fields are copied. Anything else (e.g. "role") is ignored.
export function validateRegisterBody(body) {
  const input = asObject(body);
  const errors = [];

  const firstName = collectName(input.firstName, 'firstName', errors);
  const lastName = collectName(input.lastName, 'lastName', errors);
  const email = collectEmail(input.email, errors);
  const password = collectNewPassword(input.password, email, errors);
  const phone = collectPhone(input.phone, errors);

  return finish(errors, { firstName, lastName, email, password, phone });
}

export function validateLoginBody(body) {
  const input = asObject(body);
  const errors = [];

  const email = collectEmail(input.email, errors);

  let password = '';
  if (typeof input.password !== 'string' || input.password.length === 0) {
    errors.push({ field: 'password', message: 'password is required.' });
  } else if (input.password.length > MAX_PASSWORD_LENGTH) {
    errors.push({ field: 'password', message: `password must be at most ${MAX_PASSWORD_LENGTH} characters.` });
  } else {
    password = input.password;
  }

  return finish(errors, { email, password });
}

export function validateGoogleBody(body) {
  const input = asObject(body);
  const errors = [];

  let idToken = '';
  if (typeof input.idToken !== 'string' || input.idToken.trim() === '') {
    errors.push({ field: 'idToken', message: 'idToken is required.' });
  } else if (input.idToken.length > MAX_ID_TOKEN_LENGTH) {
    errors.push({ field: 'idToken', message: 'idToken is too long.' });
  } else {
    idToken = input.idToken.trim();
  }

  return finish(errors, { idToken });
}