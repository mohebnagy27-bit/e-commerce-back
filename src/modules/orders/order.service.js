import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { applyStockDelta } from '../variants/inventory.service.js';
import { saveDefaultAddress } from '../addresses/address.service.js';

const D = Prisma.Decimal; const ZERO = new D(0); const HUNDRED = new D(100);
const DETAILS = { items: { orderBy: { createdAt: 'asc' } }, statusHistory: { orderBy: { createdAt: 'asc' } } };
const transitions = { PENDING: new Set(['CONFIRMED', 'CANCELLED']), CONFIRMED: new Set(['PROCESSING', 'CANCELLED']), PROCESSING: new Set(['SHIPPED', 'CANCELLED']), SHIPPED: new Set(['DELIVERED', 'RETURNED']), DELIVERED: new Set(['RETURNED']), CANCELLED: new Set(), RETURNED: new Set() };
const unavailable = (message = 'One or more items are unavailable.') => new AppError(message, 409, { code: 'ITEM_UNAVAILABLE' });
const conflict = (message, code = 'ORDER_CONFLICT') => new AppError(message, 409, { code });
const MAX_TRANSACTION_ATTEMPTS = 3;

function fingerprint(input) {
  const canonical = JSON.stringify({ paymentMethod: input.paymentMethod, items: input.items, deliveryAddress: input.deliveryAddress });
  return createHash('sha256').update(canonical).digest('hex');
}
function activeDiscount(product, now) {
  if (!product.discountType && product.discountValue === null) return null;
  if (!product.discountType || product.discountValue === null) throw unavailable('Product discount data is invalid.');
  if ((product.discountStartsAt && product.discountStartsAt > now) || (product.discountEndsAt && product.discountEndsAt < now)) return null;
  return { type: product.discountType, value: new D(product.discountValue) };
}
function priceItem(product, variant, quantity, now) {
  const unitPrice = new D(variant.priceOverride ?? product.price); const discount = activeDiscount(product, now);
  let discountPerUnit = ZERO;
  if (discount?.type === 'PERCENTAGE') discountPerUnit = unitPrice.mul(discount.value).div(HUNDRED);
  if (discount?.type === 'FIXED') { if (discount.value.gt(unitPrice)) throw unavailable('Product fixed discount exceeds its effective price.'); discountPerUnit = discount.value; }
  if (discountPerUnit.lt(ZERO) || discountPerUnit.gt(unitPrice)) throw unavailable('Product discount data is invalid.');
  return { unitPrice, discountPerUnit, lineTotal: unitPrice.minus(discountPerUnit).mul(quantity) };
}
function sameFingerprint(order, value) { if (order.checkoutFingerprint !== value) throw conflict('This checkout key was already used with different checkout data.', 'CHECKOUT_KEY_REUSED'); return order; }
async function existingOrder(db, userId, checkoutKey, value) { const order = await db.order.findUnique({ where: { userId_checkoutKey: { userId, checkoutKey } }, include: DETAILS }); return order ? sameFingerprint(order, value) : null; }
async function buildOrder(tx, user, input, value) {
  const existing = await existingOrder(tx, user.id, input.checkoutKey, value); if (existing) return { order: existing, repeated: true };
  const variants = await tx.productVariant.findMany({ where: { id: { in: input.items.map((item) => item.variantId) } }, include: { product: { include: { images: { where: { isPrimary: true }, take: 1 } } } } });
  if (variants.length !== input.items.length) throw unavailable();
  const byId = new Map(variants.map((variant) => [variant.id, variant])); const now = new Date(); const priced = [];
  for (const item of input.items) { const variant = byId.get(item.variantId); const product = variant?.product; if (!product || variant.productId !== item.productId || !product.isActive || product.deletedAt || !variant.isActive || variant.deletedAt) throw unavailable(); priced.push({ item, product, variant, ...priceItem(product, variant, item.quantity, now) }); }
  const rate = await tx.shippingRate.findFirst({ where: { governorateEn: input.deliveryAddress.governorate.nameEn, isActive: true } });
  if (!rate) throw new AppError('No active shipping rate is configured for this governorate.', 409, { code: 'SHIPPING_RATE_UNAVAILABLE' });
  for (const row of priced) if (!(await applyStockDelta(tx, row.variant.id, -row.item.quantity))) throw unavailable();
  const subtotal = priced.reduce((sum, row) => sum.plus(row.unitPrice.mul(row.item.quantity)), ZERO);
  const discountAmount = priced.reduce((sum, row) => sum.plus(row.discountPerUnit.mul(row.item.quantity)), ZERO);
  const shippingCost = new D(rate.cost); const total = subtotal.minus(discountAmount).plus(shippingCost); const a = input.deliveryAddress;
  const order = await tx.order.create({ data: { orderNumber: `ORD-${randomUUID().replaceAll('-', '').slice(0, 18).toUpperCase()}`, userId: user.id, checkoutKey: input.checkoutKey, checkoutFingerprint: value, customerName: a.fullName, customerEmail: user.email, customerPhone: a.phone, shippingFullName: a.fullName, shippingPhone: a.phone, shippingGovernorate: a.governorate.nameEn, shippingCity: a.city, shippingArea: a.area, shippingStreet: a.street, shippingBuildingNumber: a.buildingNumber, shippingApartmentNumber: a.apartmentNumber, shippingInstructions: a.deliveryInstructions, subtotal, discountAmount, shippingCost, total, paymentMethod: input.paymentMethod, payments: { create: { method: input.paymentMethod, status: 'PENDING', amount: total } }, items: { create: priced.map((row) => ({ productId: row.product.id, variantId: row.variant.id, productName: row.product.name, productSku: row.product.sku, variantSku: row.variant.sku, color: row.variant.color, size: row.variant.size, productImageUrl: row.product.images[0]?.url ?? null, unitPrice: row.unitPrice, discountPerUnit: row.discountPerUnit, quantity: row.item.quantity, lineTotal: row.lineTotal })) }, statusHistory: { create: { fromStatus: null, toStatus: 'PENDING', changedById: user.id, note: 'Order created.' } } }, include: DETAILS });
  await saveDefaultAddress(tx, user.id, a);
  return { order, repeated: false };
}
export async function checkout(user, input) { const value = fingerprint(input); for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) { const existing = await existingOrder(prisma, user.id, input.checkoutKey, value); if (existing) return { order: existing, repeated: true }; try { return await prisma.$transaction((tx) => buildOrder(tx, user, input, value), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }); } catch (error) { if (error?.code === 'P2034') continue; if (error?.code === 'P2002') { const winner = await existingOrder(prisma, user.id, input.checkoutKey, value); if (winner) return { order: winner, repeated: true }; continue; } throw error; } } throw conflict('Checkout conflicted with another request. Please retry.', 'CHECKOUT_CONFLICT'); }
export function listCustomerOrders(userId, { page, pageSize }) { return prisma.order.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }); }
export async function getCustomerOrder(userId, id) { const order = await prisma.order.findFirst({ where: { id, userId }, include: DETAILS }); if (!order) throw new AppError('Order not found.', 404, { code: 'ORDER_NOT_FOUND' }); return order; }
export async function listAdminOrders({ status, paymentMethod, search, page, pageSize }) {
  const where = {
    ...(status ? { status } : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(search ? { OR: [
      { orderNumber: { contains: search, mode: 'insensitive' } },
      { customerName: { contains: search, mode: 'insensitive' } },
      { customerEmail: { contains: search, mode: 'insensitive' } },
    ] } : {}),
  };
  const overviewWhere = {
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(search ? { OR: [
      { orderNumber: { contains: search, mode: 'insensitive' } },
      { customerName: { contains: search, mode: 'insensitive' } },
      { customerEmail: { contains: search, mode: 'insensitive' } },
    ] } : {}),
  };
  const [items, total, statusGroups] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { items: { select: { quantity: true } } },
    }),
    prisma.order.count({ where }),
    prisma.order.groupBy({ by: ['status'], where: overviewWhere, _count: { _all: true } }),
  ]);
  return { items, total, statusCounts: Object.fromEntries(statusGroups.map((row) => [row.status, row._count._all])) };
}
export async function getAdminOrder(id) { const order = await prisma.order.findUnique({ where: { id }, include: DETAILS }); if (!order) throw new AppError('Order not found.', 404, { code: 'ORDER_NOT_FOUND' }); return order; }
async function transition(tx, order, status, actorId, note) { if (!transitions[order.status].has(status)) throw conflict(`Cannot change an order from ${order.status} to ${status}.`, 'INVALID_ORDER_TRANSITION'); const cancelling = status === 'CANCELLED'; const changed = await tx.order.updateMany({ where: { id: order.id, status: order.status, ...(cancelling ? { stockRestoredAt: null } : {}) }, data: { status, ...(cancelling ? { stockRestoredAt: new Date() } : {}) } }); if (changed.count !== 1) throw conflict('Order changed concurrently. Reload and try again.', 'ORDER_STATUS_CONFLICT'); if (cancelling) { const items = await tx.orderItem.findMany({ where: { orderId: order.id } }); for (const item of items) if (!(await applyStockDelta(tx, item.variantId, item.quantity, { allowArchived: true }))) throw conflict('Inventory could not be restored.', 'INVENTORY_RESTORE_FAILED'); } await tx.orderStatusHistory.create({ data: { orderId: order.id, fromStatus: order.status, toStatus: status, changedById: actorId, note } }); return tx.order.findUnique({ where: { id: order.id }, include: DETAILS }); }
async function serializableOrderTransaction(work) {
  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error?.code !== 'P2034') throw error;
    }
  }
  throw conflict('Order update conflicted with another request. Please reload and try again.', 'ORDER_STATUS_CONFLICT');
}
export async function cancelCustomerOrder(userId, id) { return serializableOrderTransaction(async (tx) => { const order = await tx.order.findFirst({ where: { id, userId } }); if (!order) throw new AppError('Order not found.', 404, { code: 'ORDER_NOT_FOUND' }); if (order.status !== 'PENDING') throw conflict('Customers can cancel only pending orders.', 'ORDER_NOT_CANCELLABLE'); return transition(tx, order, 'CANCELLED', userId, 'Cancelled by customer.'); }); }
export async function updateOrderStatus(id, status, actorId, note) { return serializableOrderTransaction(async (tx) => { const order = await tx.order.findUnique({ where: { id } }); if (!order) throw new AppError('Order not found.', 404, { code: 'ORDER_NOT_FOUND' }); return transition(tx, order, status, actorId, note); }); }
