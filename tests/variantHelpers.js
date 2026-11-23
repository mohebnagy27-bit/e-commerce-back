import { randomBytes, randomUUID } from 'node:crypto';
// Imported after helpers.js, which prepares the isolated test environment first.
import { prisma } from './helpers.js';

const RUN = randomBytes(3).toString('hex');
const CATEGORY_PREFIX = `zz-test-v-${RUN}`;
const SKU_PREFIX = `ZZTEST-V-${RUN}-`;
const ORDER_PREFIX = `ZZV-${RUN}-`;

let counter = 0;
const nextId = () => `${(counter += 1)}-${randomUUID().slice(0, 6)}`;

let categoryId;
async function ensureCategory() {
  if (!categoryId) {
    const name = `${CATEGORY_PREFIX}-category`;
    categoryId = (await prisma.category.create({ data: { name, slug: name } })).id;
  }
  return categoryId;
}

export async function createTestVariant(productId, overrides = {}) {
  return prisma.productVariant.create({
    data: { productId, color: 'Default', size: 'One Size', stockQuantity: 5, ...overrides },
  });
}

export async function createTestProduct({
  isActive = true,
  deletedAt = null,
  withDefaultVariant = true,
  stockQuantity = 5,
  price = '100.00',
} = {}) {
  const n = nextId();
  const product = await prisma.product.create({
    data: {
      sku: `${SKU_PREFIX}${n}`,
      slug: `zz-test-v-${RUN}-${n}`.toLowerCase(),
      name: `zz-test variant product ${n}`,
      categoryId: await ensureCategory(),
      price,
      isActive,
      deletedAt,
    },
  });
  const variant = withDefaultVariant
    ? await createTestVariant(product.id, { stockQuantity })
    : null;
  return { product, variant };
}

// An order that references the variant, so deleting the variant must preserve it.
export function createTestOrderForVariant(userId, product, variant) {
  return prisma.order.create({
    data: {
      orderNumber: `${ORDER_PREFIX}${nextId()}`,
      userId,
      checkoutKey: randomUUID(),
      // Required by the checkout idempotency migration.  This synthetic order
      // is not created through checkout, so use a unique deterministic-for-this
      // fixture fingerprint rather than weakening the production schema.
      checkoutFingerprint: randomUUID().replaceAll('-', ''),
      customerName: 'Test Customer',
      customerEmail: 'customer@example.test',
      customerPhone: '01000000000',
      shippingFullName: 'Test Customer',
      shippingPhone: '01000000000',
      shippingGovernorate: 'Cairo',
      shippingCity: 'Cairo',
      shippingArea: 'Area',
      shippingStreet: 'Street',
      shippingBuildingNumber: '1',
      subtotal: '100.00',
      discountAmount: '0.00',
      shippingCost: '0.00',
      total: '100.00',
      paymentMethod: 'CASH_ON_DELIVERY',
      items: {
        create: [
          {
            productId: product.id,
            variantId: variant.id,
            productName: product.name,
            productSku: product.sku,
            color: variant.color,
            size: variant.size,
            unitPrice: '100.00',
            discountPerUnit: '0.00',
            quantity: 1,
            lineTotal: '100.00',
          },
        ],
      },
    },
  });
}

// Removes only rows created by this test process, identified by its unique run prefix.
// Order matters: orders (and their items) first, then products (variants cascade), then the category.
export async function cleanupVariantTestData() {
  await prisma.order.deleteMany({ where: { orderNumber: { startsWith: ORDER_PREFIX } } });
  await prisma.product.deleteMany({ where: { sku: { startsWith: SKU_PREFIX } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: CATEGORY_PREFIX } } });
}
