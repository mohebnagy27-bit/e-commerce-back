import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { MAX_STOCK } from './variant.validation.js';

const STOCK_SELECT = { id: true, stockQuantity: true, updatedAt: true };

// Variants of soft-deleted products or soft-deleted variants are frozen.
const MANAGEABLE = { deletedAt: null, product: { deletedAt: null } };

const notFound = () => new AppError('Variant not found.', 404, { code: 'VARIANT_NOT_FOUND' });

function toStock(variant) {
  return { variantId: variant.id, stockQuantity: variant.stockQuantity, updatedAt: variant.updatedAt };
}

/**
 * Atomically adds `delta` to a variant's stock in ONE SQL statement:
 *   UPDATE ... SET stock = stock + delta WHERE id = ? AND stock >= -delta  (for decreases)
 * so concurrent callers can never push stock below zero or lose an update.
 *
 * Pass a transaction client as `db` to compose it with other writes. The future checkout
 * will call this inside its order transaction. Returns the new stock row, or null when
 * nothing changed (missing/deleted variant, insufficient stock, or limit exceeded).
 */
export async function applyStockDelta(db, variantId, delta, { allowArchived = false } = {}) {
  const { count } = await db.productVariant.updateMany({
    where: {
      id: variantId,
      ...(allowArchived ? {} : MANAGEABLE),
      stockQuantity: delta < 0 ? { gte: -delta } : { lte: MAX_STOCK - delta },
    },
    data: { stockQuantity: { increment: delta } },
  });

  if (count !== 1) return null;

  // Inside a transaction our row lock is still held, so this reads our own result.
  return db.productVariant.findUnique({ where: { id: variantId }, select: STOCK_SELECT });
}

async function explainFailedDelta(db, variantId, delta) {
  const current = await db.productVariant.findFirst({
    where: { id: variantId, ...MANAGEABLE },
    select: STOCK_SELECT,
  });
  if (!current) return notFound();

  if (delta < 0) {
    return new AppError('Insufficient stock for this change.', 409, {
      code: 'INSUFFICIENT_STOCK',
      details: { availableQuantity: current.stockQuantity },
    });
  }
  return new AppError(`Stock cannot exceed ${MAX_STOCK}.`, 409, {
    code: 'STOCK_LIMIT_EXCEEDED',
    details: { availableQuantity: current.stockQuantity },
  });
}

export async function getStock(variantId) {
  const variant = await prisma.productVariant.findFirst({
    where: { id: variantId, ...MANAGEABLE },
    select: STOCK_SELECT,
  });
  if (!variant) throw notFound();
  return toStock(variant);
}

export function adjustStock(variantId, delta) {
  return prisma.$transaction(async (tx) => {
    const updated = await applyStockDelta(tx, variantId, delta);
    if (!updated) throw await explainFailedDelta(tx, variantId, delta);
    return toStock(updated);
  });
}

// Compare-and-set: succeeds only if the stock is still what the admin last saw.
export function setStock(variantId, quantity, expectedQuantity) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.productVariant.updateMany({
      where: { id: variantId, ...MANAGEABLE, stockQuantity: expectedQuantity },
      data: { stockQuantity: quantity },
    });

    if (count !== 1) {
      const current = await tx.productVariant.findFirst({
        where: { id: variantId, ...MANAGEABLE },
        select: STOCK_SELECT,
      });
      if (!current) throw notFound();
      throw new AppError('Stock has changed since you loaded it. Reload and try again.', 409, {
        code: 'STOCK_CONFLICT',
        details: { currentQuantity: current.stockQuantity },
      });
    }

    const updated = await tx.productVariant.findUnique({
      where: { id: variantId },
      select: STOCK_SELECT,
    });
    return toStock(updated);
  });
}
