import { formatMoney } from '../../utils/money.js';

// Admin view. `price` is the variant's list price before any product discount:
// priceOverride when set, otherwise the product's current price.
export function toAdminVariant(variant) {
  const basePrice = variant.priceOverride ?? variant.product?.price;

  return {
    id: variant.id,
    productId: variant.productId,
    color: variant.color,
    size: variant.size,
    sku: variant.sku,
    priceOverride: variant.priceOverride === null ? null : formatMoney(variant.priceOverride),
    price: basePrice === undefined ? null : formatMoney(basePrice),
    stockQuantity: variant.stockQuantity,
    isActive: variant.isActive,
    deletedAt: variant.deletedAt,
    createdAt: variant.createdAt,
    updatedAt: variant.updatedAt,
  };
}