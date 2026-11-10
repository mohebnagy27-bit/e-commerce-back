import { asObject, finish, omitUndefined, readOptionalBoolean } from '../../utils/validation.js';

export const NAME_MAX_LENGTH = 100;
export const SLUG_MAX_LENGTH = 100;
const DESCRIPTION_MAX_LENGTH = 1000;
const IMAGE_URL_MAX_LENGTH = 2048;
const PUBLIC_ID_MAX_LENGTH = 255;
const SORT_ORDER_MAX = 100000;
const SLUG_PATTERN = /^[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*$/u;

// One normalization rule everywhere: Unicode NFC, trimmed, inner whitespace collapsed.
export function normalizeCategoryName(value) {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ');
}

// Unicode-aware, so Arabic names produce readable slugs. Leaves room for a "-xxxx" suffix.
export function slugify(name) {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH - 5)
    .replace(/-+$/, '');
}

function readName(value, errors) {
  if (typeof value !== 'string') {
    errors.push({ field: 'name', message: 'name is required and must be a string.' });
    return undefined;
  }
  const name = normalizeCategoryName(value);
  if (name === '') {
    errors.push({ field: 'name', message: 'name must not be empty.' });
    return undefined;
  }
  if (name.length > NAME_MAX_LENGTH) {
    errors.push({ field: 'name', message: `name must be at most ${NAME_MAX_LENGTH} characters.` });
    return undefined;
  }
  return name;
}

function readSlug(value, errors) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    errors.push({ field: 'slug', message: 'slug must be a string.' });
    return undefined;
  }
  const slug = value.trim().toLowerCase();
  if (slug.length === 0 || slug.length > SLUG_MAX_LENGTH || !SLUG_PATTERN.test(slug)) {
    errors.push({
      field: 'slug',
      message: 'slug may contain only letters, numbers and single hyphens (max 100 characters).',
    });
    return undefined;
  }
  return slug;
}

function readDescription(value, errors) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    errors.push({ field: 'description', message: 'description must be a string or null.' });
    return undefined;
  }
  const text = value.trim();
  if (text === '') return null;
  if (text.length > DESCRIPTION_MAX_LENGTH) {
    errors.push({
      field: 'description',
      message: `description must be at most ${DESCRIPTION_MAX_LENGTH} characters.`,
    });
    return undefined;
  }
  return text;
}

function readSortOrder(value, errors) {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 0 || value > SORT_ORDER_MAX) {
    errors.push({
      field: 'sortOrder',
      message: `sortOrder must be an integer between 0 and ${SORT_ORDER_MAX}.`,
    });
    return undefined;
  }
  return value;
}

// imageUrl and imagePublicId always travel together (both set, or both null to remove).
function readImage(input, errors) {
  const hasUrl = Object.hasOwn(input, 'imageUrl');
  const hasPublicId = Object.hasOwn(input, 'imagePublicId');
  if (!hasUrl && !hasPublicId) return {};

  const { imageUrl, imagePublicId } = input;
  if (imageUrl === null && imagePublicId === null) {
    return { imageUrl: null, imagePublicId: null };
  }

  if (
    typeof imageUrl !== 'string' ||
    typeof imagePublicId !== 'string' ||
    imageUrl.trim() === '' ||
    imagePublicId.trim() === ''
  ) {
    errors.push({
      field: 'imageUrl',
      message: 'imageUrl and imagePublicId must be provided together (or both null to remove the image).',
    });
    return {};
  }

  const url = imageUrl.trim();
  const publicId = imagePublicId.trim();
  let validUrl = url.length <= IMAGE_URL_MAX_LENGTH;
  if (validUrl) {
    try {
      validUrl = new URL(url).protocol === 'https:';
    } catch {
      validUrl = false;
    }
  }
  if (!validUrl) {
    errors.push({ field: 'imageUrl', message: 'imageUrl must be a valid https URL.' });
  }
  if (publicId.length > PUBLIC_ID_MAX_LENGTH) {
    errors.push({
      field: 'imagePublicId',
      message: `imagePublicId must be at most ${PUBLIC_ID_MAX_LENGTH} characters.`,
    });
  }
  return validUrl && publicId.length <= PUBLIC_ID_MAX_LENGTH
    ? { imageUrl: url, imagePublicId: publicId }
    : {};
}

export function validateCreateCategoryBody(body) {
  const input = asObject(body);
  const errors = [];

  const data = omitUndefined({
    name: readName(input.name, errors),
    slug: readSlug(input.slug, errors),
    description: readDescription(input.description, errors),
    sortOrder: readSortOrder(input.sortOrder, errors),
    isActive: readOptionalBoolean(input.isActive, 'isActive', errors),
    ...readImage(input, errors),
  });

  return finish(errors, data);
}

export function validateUpdateCategoryBody(body) {
  const input = asObject(body);
  const errors = [];

  const data = omitUndefined({
    name: Object.hasOwn(input, 'name') ? readName(input.name, errors) : undefined,
    slug: readSlug(input.slug, errors),
    description: readDescription(input.description, errors),
    sortOrder: readSortOrder(input.sortOrder, errors),
    isActive: readOptionalBoolean(input.isActive, 'isActive', errors),
    ...readImage(input, errors),
  });

  if (errors.length === 0 && Object.keys(data).length === 0) {
    errors.push({ field: 'body', message: 'At least one field to update is required.' });
  }

  return finish(errors, data);
}

export function validateStatusBody(body) {
  const input = asObject(body);
  const errors = [];

  const isActive = readOptionalBoolean(input.isActive, 'isActive', errors);
  if (isActive === undefined && errors.length === 0) {
    errors.push({ field: 'isActive', message: 'isActive is required and must be a boolean.' });
  }

  return finish(errors, { isActive });
}

export function validateCategoryListQuery(query) {
  const errors = [];
  let isActive;

  const raw = query?.isActive;
  if (raw !== undefined) {
    if (raw === 'true') isActive = true;
    else if (raw === 'false') isActive = false;
    else errors.push({ field: 'isActive', message: 'isActive must be "true" or "false".' });
  }

  return finish(errors, { isActive });
}