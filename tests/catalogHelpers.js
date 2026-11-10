import { randomUUID } from 'node:crypto';
// Imported after helpers.js, which prepares the isolated test environment first.
import { prisma } from './helpers.js';

export const TEST_CATEGORY_PREFIX = 'zz-test';
export const TEST_SKU_PREFIX = 'ZZTEST-';

export function testCategoryName(label = 'category') {
  return `${TEST_CATEGORY_PREFIX}-${label}-${randomUUID().slice(0, 8)}`;
}

export function createCategoryRecord({ label = 'category', isActive = true, sortOrder = 0 } = {}) {
  const name = testCategoryName(label);
  return prisma.category.create({ data: { name, slug: name, isActive, sortOrder } });
}

export function createProductRecord(categoryId) {
  const suffix = randomUUID().slice(0, 8);
  return prisma.product.create({
    data: {
      sku: `${TEST_SKU_PREFIX}${suffix}`,
      slug: `zz-test-product-${suffix}`,
      name: `zz-test product ${suffix}`,
      categoryId,
      price: '10.00',
    },
  });
}

// Only rows created by tests are removed: products by SKU prefix, categories by name prefix.
export async function cleanupTestCategories() {
  await prisma.product.deleteMany({ where: { sku: { startsWith: TEST_SKU_PREFIX } } });
  await prisma.category.deleteMany({
    where: { name: { startsWith: TEST_CATEGORY_PREFIX, mode: 'insensitive' } },
  });
}

export function countNonTestCategories() {
  return prisma.category.count({
    where: { NOT: { name: { startsWith: TEST_CATEGORY_PREFIX, mode: 'insensitive' } } },
  });
}

// Shipping rates have no free-text marker, so only the IDs created by this process are removed.
const trackedRateIds = new Set();

export function trackShippingRate(id) {
  trackedRateIds.add(id);
}

export async function cleanupTrackedShippingRates() {
  const ids = [...trackedRateIds];
  trackedRateIds.clear();
  if (ids.length > 0) {
    await prisma.shippingRate.deleteMany({ where: { id: { in: ids } } });
  }
}