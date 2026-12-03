import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
// Importing helpers first is intentional: it validates and selects TEST_DATABASE_URL.
import { api, cleanupTestData, createUser, prisma, signTestAccessToken, startServer } from './helpers.js';
import { cleanupVariantTestData, createTestProduct, createTestVariant } from './variantHelpers.js';

describe('Orders and checkout', () => {
  let server;
  let customer;
  let otherCustomer;
  let admin;
  let customerToken;
  let otherToken;
  let adminToken;
  let cairoRateId;
  const orderIds = new Set();

  const call = (method, path, { token, body } = {}) => api(server.baseUrl, method, path, { token, body });
  const asCustomer = (method, path, body) => call(method, path, { token: customerToken, body });
  const asAdmin = (method, path, body) => call(method, path, { token: adminToken, body });
  const address = (overrides = {}) => ({ fullName: 'Mona Ali', phone: '01012345678', governorateCode: 'cairo', city: 'Cairo', area: 'Nasr City', street: 'Street', buildingNumber: '12', ...overrides });
  const checkoutBody = (product, variant, overrides = {}) => ({ checkoutKey: randomUUID(), paymentMethod: 'CASH_ON_DELIVERY', items: [{ productId: product.id, variantId: variant.id, quantity: 1 }], deliveryAddress: address(), ...overrides });
  const checkout = async (product, variant, overrides = {}, token = customerToken) => {
    const result = await call('POST', '/api/orders/checkout', { token, body: checkoutBody(product, variant, overrides) });
    if (result.body?.data?.order?.id) orderIds.add(result.body.data.order.id);
    return result;
  };
  const storedOrder = (id) => prisma.order.findUnique({ where: { id }, include: { items: true, payments: true, statusHistory: true } });

  before(async () => {
    server = await startServer();
    customer = (await createUser()).user;
    otherCustomer = (await createUser()).user;
    admin = (await createUser({ role: 'ADMIN' })).user;
    customerToken = signTestAccessToken(customer);
    otherToken = signTestAccessToken(otherCustomer);
    adminToken = signTestAccessToken(admin);
    const rate = await prisma.shippingRate.upsert({
      where: { governorateEn: 'Cairo' },
      update: { cost: '25.00', isActive: true },
      create: { governorateEn: 'Cairo', governorateAr: 'القاهرة', cost: '25.00', isActive: true },
    });
    cairoRateId = rate.id;
  });

  after(async () => {
    const ids = [...orderIds];
    if (ids.length) {
      await prisma.payment.deleteMany({ where: { orderId: { in: ids } } });
      await prisma.order.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.shippingRate.deleteMany({ where: { id: cairoRateId } });
    await cleanupVariantTestData();
    await cleanupTestData();
    await server.close();
    await prisma.$disconnect();
  });

  it('enforces authentication and customer-only checkout', async () => {
    const { product, variant } = await createTestProduct();
    const body = checkoutBody(product, variant);
    assert.equal((await call('POST', '/api/orders/checkout', { body })).status, 401);
    assert.equal((await call('POST', '/api/orders/checkout', { token: adminToken, body })).status, 403);
  });

  it('creates server-priced snapshots, one pending payment, history and deducts inventory', async () => {
    const { product, variant } = await createTestProduct({ price: '100.00', stockQuantity: 5 });
    await prisma.product.update({ where: { id: product.id }, data: { discountType: 'PERCENTAGE', discountValue: '10.00' } });
    const response = await checkout(product, variant, { paymentMethod: 'INSTAPAY', items: [{ productId: product.id, variantId: variant.id, quantity: 2 }] });
    assert.equal(response.status, 201);
    const order = await storedOrder(response.body.data.order.id);
    assert.equal(order.subtotal.toFixed(2), '200.00');
    assert.equal(order.discountAmount.toFixed(2), '20.00');
    assert.equal(order.shippingCost.toFixed(2), '25.00');
    assert.equal(order.total.toFixed(2), '205.00');
    assert.equal(order.paymentStatus, 'PENDING');
    assert.equal(order.items[0].unitPrice.toFixed(2), '100.00');
    assert.equal(order.items[0].discountPerUnit.toFixed(2), '10.00');
    assert.equal(order.items[0].lineTotal.toFixed(2), '180.00');
    assert.equal(order.payments.length, 1);
    assert.equal(order.payments[0].method, 'INSTAPAY');
    assert.equal(order.payments[0].status, 'PENDING');
    assert.equal(order.statusHistory.length, 1);
    assert.equal(order.statusHistory[0].toStatus, 'PENDING');
    assert.equal((await prisma.productVariant.findUnique({ where: { id: variant.id } })).stockQuantity, 3);
  });

  it('uses the effective variant price and fixed discount without trusting client prices', async () => {
    const { product } = await createTestProduct({ withDefaultVariant: false, price: '500.00' });
    const variant = await createTestVariant(product.id, { stockQuantity: 3, priceOverride: '120.00' });
    await prisma.product.update({ where: { id: product.id }, data: { discountType: 'FIXED', discountValue: '20.00' } });
    const response = await checkout(product, variant, { items: [{ productId: product.id, variantId: variant.id, quantity: 2, price: '0.01' }] });
    assert.equal(response.status, 201);
    const order = await storedOrder(response.body.data.order.id);
    assert.equal(order.subtotal.toFixed(2), '240.00');
    assert.equal(order.discountAmount.toFixed(2), '40.00');
    assert.equal(order.total.toFixed(2), '225.00');
    assert.equal(order.items[0].unitPrice.toFixed(2), '120.00');
  });

  it('normalizes duplicate variant lines and rejects invalid or unavailable checkouts without side effects', async () => {
    const { product, variant } = await createTestProduct({ stockQuantity: 3 });
    const duplicate = await checkout(product, variant, { items: [
      { productId: product.id, variantId: variant.id, quantity: 1 },
      { productId: product.id, variantId: variant.id, quantity: 2 },
    ] });
    assert.equal(duplicate.status, 201);
    assert.equal((await storedOrder(duplicate.body.data.order.id)).items[0].quantity, 3);
    const { product: otherProduct, variant: otherVariant } = await createTestProduct();
    const before = await prisma.order.count({ where: { userId: customer.id } });
    const invalidBodies = [
      { items: [{ productId: randomUUID(), variantId: randomUUID(), quantity: 1 }] },
      { items: [{ productId: product.id, variantId: otherVariant.id, quantity: 1 }] },
      { items: [{ productId: otherProduct.id, variantId: otherVariant.id, quantity: 0 }] },
      { deliveryAddress: address({ governorateCode: 'atlantis' }) },
      { deliveryAddress: address({ governorateCode: 'giza' }) },
    ];
    for (const overrides of invalidBodies) assert.ok((await checkout(product, variant, overrides)).status >= 400);
    assert.equal(await prisma.order.count({ where: { userId: customer.id } }), before);
    assert.equal((await prisma.productVariant.findUnique({ where: { id: otherVariant.id } })).stockQuantity, 5);
  });

  it('rejects inactive/deleted catalog entries and insufficient stock without creating an order', async () => {
    const inactive = await createTestProduct({ isActive: false });
    const deleted = await createTestProduct({ isActive: false, deletedAt: new Date() });
    const productWithInactiveVariant = await createTestProduct({ withDefaultVariant: false });
    const inactiveVariant = await createTestVariant(productWithInactiveVariant.product.id, { isActive: false, stockQuantity: 5 });
    const scarce = await createTestProduct({ stockQuantity: 1 });
    for (const [product, variant, quantity] of [[inactive.product, inactive.variant, 1], [deleted.product, deleted.variant, 1], [productWithInactiveVariant.product, inactiveVariant, 1], [scarce.product, scarce.variant, 2]]) {
      const result = await checkout(product, variant, { items: [{ productId: product.id, variantId: variant.id, quantity }] });
      assert.equal(result.status, 409);
    }
    assert.equal((await prisma.productVariant.findUnique({ where: { id: scarce.variant.id } })).stockQuantity, 1);
  });

  it('is idempotent per customer and rejects reuse with a different normalized payload', async () => {
    const { product, variant } = await createTestProduct({ stockQuantity: 5 });
    const checkoutKey = randomUUID();
    const first = await checkout(product, variant, { checkoutKey });
    const retry = await checkout(product, variant, { checkoutKey });
    assert.equal(first.status, 201);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.data.order.id, first.body.data.order.id);
    assert.equal((await prisma.productVariant.findUnique({ where: { id: variant.id } })).stockQuantity, 4);
    const changed = await checkout(product, variant, { checkoutKey, deliveryAddress: address({ city: 'Giza' }) });
    assert.equal(changed.status, 409);
    assert.equal(changed.body.code, 'CHECKOUT_KEY_REUSED');
    const other = await checkout(product, variant, { checkoutKey }, otherToken);
    assert.equal(other.status, 201);
  });

  it('does not oversell when two customers compete for one unit', async () => {
    const { product, variant } = await createTestProduct({ stockQuantity: 1 });
    const [first, second] = await Promise.all([
      checkout(product, variant, {}, customerToken),
      checkout(product, variant, {}, otherToken),
    ]);
    assert.deepEqual([first.status, second.status].sort((a, b) => a - b), [201, 409]);
    assert.equal((await prisma.productVariant.findUnique({ where: { id: variant.id } })).stockQuantity, 0);
  });

  it('scopes customer reads and cancellation, restoring inventory exactly once with one history entry', async () => {
    const { product, variant } = await createTestProduct({ stockQuantity: 2 });
    const created = await checkout(product, variant);
    const id = created.body.data.order.id;
    assert.equal((await asCustomer('GET', '/api/orders')).status, 200);
    assert.equal((await call('GET', `/api/orders/${id}`, { token: otherToken })).status, 404);
    const cancelled = await asCustomer('POST', `/api/orders/${id}/cancel`);
    assert.equal(cancelled.status, 200);
    assert.equal((await prisma.productVariant.findUnique({ where: { id: variant.id } })).stockQuantity, 2);
    const repeated = await asCustomer('POST', `/api/orders/${id}/cancel`);
    assert.equal(repeated.status, 409);
    const order = await storedOrder(id);
    assert.equal(order.status, 'CANCELLED');
    assert.equal(order.statusHistory.filter((entry) => entry.toStatus === 'CANCELLED').length, 1);
  });

  it('gives admins paginated order summaries with customer email and individual-unit counts', async () => {
    const { product, variant } = await createTestProduct({ stockQuantity: 5 });
    const created = await checkout(product, variant, { items: [{ productId: product.id, variantId: variant.id, quantity: 3 }] });
    const list = await asAdmin('GET', `/api/admin/orders?search=${encodeURIComponent(created.body.data.order.orderNumber)}&page=1&pageSize=10`);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.total, 1);
    assert.equal(list.body.data.totalPages, 1);
    assert.equal(list.body.data.orders[0].customerName, 'Mona Ali');
    assert.equal(list.body.data.orders[0].customerEmail, customer.email);
    assert.deepEqual(list.body.data.orders[0].items, [{ quantity: 3 }]);
  });

  it('enforces admin transition rules, records the admin actor, and leaves returned stock/payment untouched', async () => {
    const { product, variant } = await createTestProduct({ stockQuantity: 2 });
    const created = await checkout(product, variant, { paymentMethod: 'VISA' });
    const id = created.body.data.order.id;
    assert.equal((await call('GET', `/api/admin/orders/${id}`, { token: customerToken })).status, 403);
    assert.equal((await asAdmin('PATCH', `/api/admin/orders/${id}/status`, { status: 'SHIPPED' })).status, 409);
    for (const status of ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'RETURNED']) {
      assert.equal((await asAdmin('PATCH', `/api/admin/orders/${id}/status`, { status, note: `to ${status}` })).status, 200);
    }
    const order = await storedOrder(id);
    assert.equal(order.status, 'RETURNED');
    assert.equal(order.payments[0].status, 'PENDING');
    assert.equal((await prisma.productVariant.findUnique({ where: { id: variant.id } })).stockQuantity, 1);
    assert.equal(order.statusHistory.length, 5);
    assert.ok(order.statusHistory.slice(1).every((entry) => entry.changedById === admin.id));
  });
});
