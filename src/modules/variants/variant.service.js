import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { normalizeOption } from './variant.validation.js';

const VARIANT_SELECT = {
  id: true,
  productId: true,
  color: true,
  size: true,
  sku: true,
  priceOverride: true,
  stockQuantity: true,
  isActive: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  product: { select: { price: true, deletedAt: true } },
};

const variantNotFound = () => new AppError('Variant not found.', 404, { code: 'VARIANT_NOT_FOUND' });
const productNotFound = () => new AppError('Product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });
const lastVariant = () =>
  new AppError('The last remaining variant of a product cannot be deleted.', 409, {
    code: 'LAST_VARIANT',
  });

function isSkuConflict(error) {
  const target = error?.meta?.target;
  const text = Array.isArray(target) ? target.join(',') : String(target ?? '');
  return text.includes('sku');
}

async function duplicateError(productId, color, size) {
  // Point the admin at a soft-deleted variant with the same options so they can restore it.
  const key = (value) => normalizeOption(value).toLowerCase();
  const archived = await prisma.productVariant.findMany({
    where: { productId, deletedAt: { not: null } },
    select: { id: true, color: true, size: true },
  });
  const match = color && size && archived.find((v) => key(v.color) === key(color) && key(v.size) === key(size));

  return new AppError(
    match
      ? 'A deleted variant with these options exists. Restore it instead of creating a new one.'
      : 'A variant with this color and size already exists for the product.',
    409,
    {
      code: 'VARIANT_ALREADY_EXISTS',
      ...(match ? { details: { variantId: match.id, deleted: true } } : {}),
    }
  );
}

function mapWriteError(error, productId, color, size) {
  if (error?.code === 'P2025') return variantNotFound();
  if (error?.code === 'P2002') {
    return isSkuConflict(error)
      ? new AppError('A variant with this SKU already exists.', 409, { code: 'VARIANT_SKU_TAKEN' })
      : duplicateError(productId, color, size);
  }
  return error;
}

async function loadProduct(productId) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, isActive: true, deletedAt: true },
  });
  if (!product || product.deletedAt) throw productNotFound();
  return product;
}

// Soft-deleted variants and variants of soft-deleted products are invisible to admin operations.
export async function getVariant(id) {
  const variant = await prisma.productVariant.findUnique({ where: { id }, select: VARIANT_SELECT });
  if (!variant || variant.deletedAt || variant.product.deletedAt) throw variantNotFound();
  return variant;
}

export async function listVariants(productId, { includeDeleted = false } = {}) {
  await loadProduct(productId);
  return prisma.productVariant.findMany({
    where: { productId, ...(includeDeleted ? {} : { deletedAt: null }) },
    select: VARIANT_SELECT,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

export async function createVariant(productId, input) {
  const product = await loadProduct(productId);
  if (!product.isActive) {
    throw new AppError('Variants cannot be added to an inactive product.', 409, {
      code: 'PRODUCT_INACTIVE',
    });
  }

  try {
    return await prisma.productVariant.create({
      data: { ...input, productId },
      select: VARIANT_SELECT,
    });
  } catch (error) {
    throw await mapWriteError(error, productId, input.color, input.size);
  }
}

export async function updateVariant(id, changes) {
  const existing = await getVariant(id);

  try {
    return await prisma.productVariant.update({
      where: { id },
      data: changes,
      select: VARIANT_SELECT,
    });
  } catch (error) {
    throw await mapWriteError(
      error,
      existing.productId,
      changes.color ?? existing.color,
      changes.size ?? existing.size
    );
  }
}

/**
 * Deletes a variant while protecting history:
 *  - the last remaining variant of a product is never deleted;
 *  - variants referenced by orders are soft-deleted (kept, deactivated, hidden);
 *  - unreferenced variants are physically deleted.
 * The product and variant rows are locked, so two concurrent deletes cannot remove the last
 * two variants, and a concurrent order cannot reference a variant while it is being deleted.
 */
export async function deleteVariant(id) {
  const variant = await getVariant(id);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" = ${variant.productId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "product_variants" WHERE "id" = ${id}::uuid FOR UPDATE`;

    const remaining = await tx.productVariant.count({
      where: { productId: variant.productId, deletedAt: null, id: { not: id } },
    });
    if (remaining === 0) throw lastVariant();

    const referenced = await tx.orderItem.count({ where: { variantId: id } });
    if (referenced > 0) {
      await tx.productVariant.update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false },
      });
      return { mode: 'soft' };
    }

    await tx.productVariant.delete({ where: { id } });
    return { mode: 'hard' };
  });
}

// Brings a soft-deleted variant back. It stays inactive until an admin activates it.
export async function restoreVariant(id) {
  const variant = await prisma.productVariant.findUnique({ where: { id }, select: VARIANT_SELECT });
  if (!variant || variant.product.deletedAt) throw variantNotFound();
  if (!variant.deletedAt) {
    throw new AppError('This variant is not deleted.', 409, { code: 'VARIANT_NOT_DELETED' });
  }

  return prisma.productVariant.update({
    where: { id },
    data: { deletedAt: null },
    select: VARIANT_SELECT,
  });
}