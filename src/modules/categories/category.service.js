import { randomBytes } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { slugify } from './category.validation.js';

const PUBLIC_SELECT = { id: true, name: true, slug: true, description: true, imageUrl: true };

const ADMIN_SELECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  imageUrl: true,
  imagePublicId: true,
  isActive: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { products: true } },
};

const ORDER_BY = [{ sortOrder: 'asc' }, { name: 'asc' }];
const MAX_SLUG_ATTEMPTS = 5;

const notFound = () => new AppError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });
const nameTaken = () =>
  new AppError('A category with this name already exists.', 409, { code: 'CATEGORY_NAME_TAKEN' });
const slugTaken = () =>
  new AppError('A category with this slug already exists.', 409, { code: 'CATEGORY_SLUG_TAKEN' });
const hasProducts = () =>
  new AppError(
    'This category still has products and cannot be deleted. Deactivate it instead.',
    409,
    { code: 'CATEGORY_HAS_PRODUCTS' }
  );

function isSlugConflict(error) {
  const target = error?.meta?.target;
  const text = Array.isArray(target) ? target.join(',') : String(target ?? '');
  return text.includes('slug');
}

// ---------- Public ----------

export function listPublicCategories() {
  return prisma.category.findMany({
    where: { isActive: true },
    select: PUBLIC_SELECT,
    orderBy: ORDER_BY,
  });
}

export async function getPublicCategory(id) {
  const category = await prisma.category.findFirst({
    where: { id, isActive: true },
    select: PUBLIC_SELECT,
  });
  if (!category) throw notFound();
  return category;
}

// ---------- Admin ----------

export function listAdminCategories({ isActive } = {}) {
  return prisma.category.findMany({
    where: isActive === undefined ? {} : { isActive },
    select: ADMIN_SELECT,
    orderBy: ORDER_BY,
  });
}

export async function getAdminCategory(id) {
  const category = await prisma.category.findUnique({ where: { id }, select: ADMIN_SELECT });
  if (!category) throw notFound();
  return category;
}

export async function createCategory(input) {
  const explicitSlug = input.slug !== undefined;
  const baseSlug = explicitSlug
    ? input.slug
    : slugify(input.name) || `category-${randomBytes(3).toString('hex')}`;
  const { slug: ignored, ...fields } = input;

  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${randomBytes(2).toString('hex')}`;

    try {
      return await prisma.category.create({ data: { ...fields, slug }, select: ADMIN_SELECT });
    } catch (error) {
      if (error?.code !== 'P2002') throw error;
      if (!isSlugConflict(error)) throw nameTaken();
      if (explicitSlug) throw slugTaken();
      // Auto-generated slug collided: retry with a random suffix.
    }
  }

  throw slugTaken();
}

export async function updateCategory(id, changes) {
  try {
    return await prisma.category.update({ where: { id }, data: changes, select: ADMIN_SELECT });
  } catch (error) {
    if (error?.code === 'P2025') throw notFound();
    if (error?.code === 'P2002') throw isSlugConflict(error) ? slugTaken() : nameTaken();
    throw error;
  }
}

export async function deleteCategory(id) {
  const category = await prisma.category.findUnique({
    where: { id },
    select: { id: true, _count: { select: { products: true } } },
  });
  if (!category) throw notFound();
  if (category._count.products > 0) throw hasProducts();

  try {
    await prisma.category.delete({ where: { id } });
  } catch (error) {
    // The Restrict foreign key is the last line of defence against a concurrent product insert.
    if (error?.code === 'P2003') throw hasProducts();
    if (error?.code === 'P2025') throw notFound();
    throw error;
  }
}