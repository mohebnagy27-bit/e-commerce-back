// Everything the storefront may see about a variant, in one place.
//
// The product module must:
//   1. load variants with   where: PUBLIC_VARIANT_FILTER,  select: PUBLIC_VARIANT_SELECT
//   2. compute each variant's public price with ITS EXISTING price/discount helper, using
//      (variant.priceOverride ?? product.price) as the base price, and pass the result as `price`.
// This module never calculates prices or discounts, so there is no duplicated logic.

export const PUBLIC_VARIANT_FILTER = Object.freeze({ isActive: true, deletedAt: null });

export const PUBLIC_VARIANT_SELECT = Object.freeze({
  id: true,
  color: true,
  size: true,
  priceOverride: true,
  stockQuantity: true,
});

export function toPublicVariant(variant, { price }) {
  return {
    id: variant.id,
    color: variant.color,
    size: variant.size,
    price,
    inStock: variant.stockQuantity > 0,
    availableQuantity: variant.stockQuantity,
  };
}

// For the future checkout: one definition of "can be bought right now".
export function isVariantPurchasable(product, variant) {
  return Boolean(
    product &&
      variant &&
      product.isActive &&
      !product.deletedAt &&
      variant.isActive &&
      !variant.deletedAt
  );
}