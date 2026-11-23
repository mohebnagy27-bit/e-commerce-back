import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
// Helpers select and guard the isolated TEST_DATABASE_URL before importing app code.
import { api, cleanupTestData, createUser, prisma, signTestAccessToken, startServer } from './helpers.js';
import { cleanupVariantTestData, createTestProduct } from './variantHelpers.js';

describe('Payments', () => {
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
  const checkoutBody = (product, variant, method) => ({
    checkoutKey: randomUUID(), paymentMethod: method,
    items: [{ productId: product.id, variantId: variant.id, quantity: 1 }],
    deliveryAddress: { fullName: 'Mona Ali', phone: '01012345678', governorateCode: 'cairo', city: 'Cairo', area: 'Nasr City', street: 'Street', buildingNumber: '12' },
  });
  async function createOrder(method = 'CASH_ON_DELIVERY', token = customerToken) {
    const { product, variant } = await createTestProduct({ stockQuantity: 4 });
    const response = await call('POST', '/api/orders/checkout', { token, body: checkoutBody(product, variant, method) });
    assert.equal(response.status, 201);
    orderIds.add(response.body.data.order.id);
    return response.body.data.order.id;
  }
  const paymentFor = (orderId) => prisma.payment.findFirst({ where: { orderId } });
  const orderFor = (id) => prisma.order.findUnique({ where: { id } });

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

  it('rejects unauthenticated requests and keeps customers out of admin payment routes', async () => {
    const id = randomUUID();
    assert.equal((await call('GET', `/api/orders/${id}/payment`)).status, 401);
    assert.equal((await call('GET', `/api/admin/orders/${id}/payment`)).status, 401);
    assert.equal((await call('POST', `/api/admin/orders/${id}/payment/confirm`, { body: {} })).status, 401);
    assert.equal((await call('GET', `/api/admin/orders/${id}/payment`, { token: customerToken })).status, 403);
  });

  it('lets a customer view only their own payment, without admin audit fields', async () => {
    const id = await createOrder();
    const mine = await call('GET', `/api/orders/${id}/payment`, { token: customerToken });
    assert.equal(mine.status, 200);
    assert.deepEqual(Object.keys(mine.body.data.payment).sort(), ['amount', 'currency', 'method', 'paidAt', 'status']);
    assert.equal(mine.body.data.payment.status, 'PENDING');
    assert.equal((await call('GET', `/api/orders/${id}/payment`, { token: otherToken })).status, 404);
    assert.equal((await call('POST', `/api/admin/orders/${id}/payment/confirm`, { token: customerToken, body: {} })).status, 403);
  });

  it('lets an admin view payment audit details for an order', async () => {
    const id = await createOrder();
    const response = await call('GET', `/api/admin/orders/${id}/payment`, { token: adminToken });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.payment.orderId, id);
    assert.equal(response.body.data.payment.confirmedById, null);
    assert.equal(response.body.data.payment.status, 'PENDING');
  });

  it('manually confirms pending COD and InstaPay payments atomically as the authenticated admin', async () => {
    for (const method of ['CASH_ON_DELIVERY', 'INSTAPAY']) {
      const id = await createOrder(method);
      const response = await call('POST', `/api/admin/orders/${id}/payment/confirm`, { token: adminToken, body: { adminNote: `verified ${method}` } });
      assert.equal(response.status, 200);
      assert.equal(response.body.data.payment.status, 'PAID');
      assert.equal(response.body.data.payment.confirmedById, admin.id);
      const payment = await paymentFor(id);
      const order = await orderFor(id);
      assert.equal(payment.status, 'PAID');
      assert.equal(payment.confirmedById, admin.id);
      assert.ok(payment.paidAt);
      assert.equal(payment.adminNote, `verified ${method}`);
      assert.equal(order.paymentStatus, 'PAID');
    }
  });

  it('never simulates Visa payment and leaves both payment summaries pending', async () => {
    const id = await createOrder('VISA');
    const response = await call('POST', `/api/admin/orders/${id}/payment/confirm`, { token: adminToken, body: {} });
    assert.equal(response.status, 409);
    assert.equal(response.body.code, 'PAYMENT_METHOD_NOT_MANUALLY_CONFIRMABLE');
    assert.equal((await paymentFor(id)).status, 'PENDING');
    assert.equal((await orderFor(id)).paymentStatus, 'PENDING');
  });

  it('prevents duplicate and concurrent confirmation from creating conflicting audit data', async () => {
    const id = await createOrder();
    const [first, second] = await Promise.all([
      call('POST', `/api/admin/orders/${id}/payment/confirm`, { token: adminToken, body: {} }),
      call('POST', `/api/admin/orders/${id}/payment/confirm`, { token: adminToken, body: {} }),
    ]);
    assert.deepEqual([first.status, second.status].sort((a, b) => a - b), [200, 409]);
    const repeat = await call('POST', `/api/admin/orders/${id}/payment/confirm`, { token: adminToken, body: {} });
    assert.equal(repeat.status, 409);
    const payment = await paymentFor(id);
    assert.equal(payment.status, 'PAID');
    assert.equal(payment.confirmedById, admin.id);
  });

  it('rolls back payment confirmation if the order summary cannot be updated', async () => {
    const id = await createOrder();
    // Deliberately create stale summary state to force the second conditional
    // write to fail. The preceding Payment update must be rolled back.
    await prisma.order.update({ where: { id }, data: { paymentStatus: 'PAID' } });
    const response = await call('POST', `/api/admin/orders/${id}/payment/confirm`, { token: adminToken, body: {} });
    assert.equal(response.status, 409);
    const payment = await paymentFor(id);
    assert.equal(payment.status, 'PENDING');
    assert.equal(payment.paidAt, null);
    assert.equal(payment.confirmedById, null);
  });

  it('does not automatically refund or confirm payments for cancelled and returned orders', async () => {
    const cancelledId = await createOrder();
    assert.equal((await call('POST', `/api/orders/${cancelledId}/cancel`, { token: customerToken })).status, 200);
    assert.equal((await paymentFor(cancelledId)).status, 'PENDING');
    const cancelledConfirm = await call('POST', `/api/admin/orders/${cancelledId}/payment/confirm`, { token: adminToken, body: {} });
    assert.equal(cancelledConfirm.status, 409);
    assert.equal(cancelledConfirm.body.code, 'PAYMENT_NOT_CONFIRMABLE');

    const returnedId = await createOrder();
    for (const status of ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'RETURNED']) {
      assert.equal((await call('PATCH', `/api/admin/orders/${returnedId}/status`, { token: adminToken, body: { status } })).status, 200);
    }
    assert.equal((await paymentFor(returnedId)).status, 'PENDING');
    assert.equal((await orderFor(returnedId)).paymentStatus, 'PENDING');
  });
});
