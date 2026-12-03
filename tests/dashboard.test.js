import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, cleanupTestData, createUser, prisma, signTestAccessToken, startServer } from './helpers.js';
import { cleanupVariantTestData, createTestProduct } from './variantHelpers.js';

describe('Admin dashboard statistics', () => {
  let server;
  let adminToken;
  let customerToken;
  let cairoRateId;
  const orderIds = new Set();
  const call = (method, path, { token, body } = {}) => api(server.baseUrl, method, path, { token, body });

  async function createOrder({ paidAt, createdAt = paidAt, status = 'PENDING', paymentStatus, paymentRecordStatus } = {}) {
    const { product, variant } = await createTestProduct({ stockQuantity: 3, price: '100.00' });
    const response = await call('POST', '/api/orders/checkout', { token: customerToken, body: { checkoutKey: randomUUID(), paymentMethod: 'CASH_ON_DELIVERY', items: [{ productId: product.id, variantId: variant.id, quantity: 1 }], deliveryAddress: { fullName: 'Mona', phone: '01012345678', governorateCode: 'cairo', city: 'Cairo', area: 'Area', street: 'Street', buildingNumber: '1' } } });
    assert.equal(response.status, 201);
    const id = response.body.data.order.id;
    orderIds.add(id);
    if (paidAt || createdAt) {
      await prisma.$transaction([
        ...(paymentRecordStatus ? [prisma.payment.updateMany({ where: { orderId: id }, data: { status: paymentRecordStatus, paidAt: paidAt ?? null } })] : paidAt ? [prisma.payment.updateMany({ where: { orderId: id }, data: { status: 'PAID', paidAt } })] : []),
        prisma.order.update({ where: { id }, data: { ...(paymentStatus ? { paymentStatus } : paidAt ? { paymentStatus: 'PAID' } : {}), status, createdAt } }),
      ]);
    }
    return id;
  }

  before(async () => {
    server = await startServer();
    adminToken = signTestAccessToken((await createUser({ role: 'ADMIN' })).user);
    customerToken = signTestAccessToken((await createUser()).user);
    const rate = await prisma.shippingRate.upsert({ where: { governorateEn: 'Cairo' }, update: { cost: '25', isActive: true }, create: { governorateEn: 'Cairo', governorateAr: 'القاهرة', cost: '25', isActive: true } });
    cairoRateId = rate.id;
  });

  after(async () => {
    const ids = [...orderIds];
    if (ids.length) { await prisma.payment.deleteMany({ where: { orderId: { in: ids } } }); await prisma.order.deleteMany({ where: { id: { in: ids } } }); }
    await prisma.shippingRate.deleteMany({ where: { id: cairoRateId } });
    await cleanupVariantTestData();
    await cleanupTestData();
    await server.close();
    await prisma.$disconnect();
  });

  it('is admin-only', async () => {
    assert.equal((await call('GET', '/api/admin/dashboard/statistics')).status, 401);
    assert.equal((await call('GET', '/api/admin/dashboard/statistics', { token: customerToken })).status, 403);
  });

  it('counts orders separately from paid non-cancelled revenue and builds daily chart data', async () => {
    await createOrder({ paidAt: new Date('2026-01-03T12:00:00.000Z') });
    await createOrder({ createdAt: new Date('2026-01-04T12:00:00.000Z') });
    await createOrder({ paidAt: new Date('2026-01-05T12:00:00.000Z'), status: 'CANCELLED' });
    const response = await call('GET', '/api/admin/dashboard/statistics?from=2026-01-01&to=2026-01-31&interval=day', { token: adminToken });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.summary.totalOrders, 3);
    assert.equal(response.body.data.summary.paidRevenue, '125.00');
    assert.equal(response.body.data.summary.paidPaymentCount, 1);
    assert.deepEqual(response.body.data.salesChart, [{ date: '2026-01-03', revenue: '125.00', paymentCount: 1 }]);
  });

  it('supports empty date ranges, monthly grouping, comparison, and validates ranges', async () => {
    await createOrder({ paidAt: new Date('2026-02-04T12:00:00.000Z') });
    const empty = await call('GET', '/api/admin/dashboard/statistics?from=2026-03-01&to=2026-03-31&interval=month', { token: adminToken });
    assert.equal(empty.status, 200);
    assert.equal(empty.body.data.summary.paidRevenue, '0.00');
    assert.deepEqual(empty.body.data.salesChart, []);
    const comparison = await call('GET', '/api/admin/dashboard/sales-comparison?from=2026-02-01&to=2026-02-28&compareFrom=2026-01-01&compareTo=2026-01-31', { token: adminToken });
    assert.equal(comparison.status, 200);
    assert.equal(comparison.body.data.current.revenue, '125.00');
    assert.equal(comparison.body.data.comparison.revenue, '125.00');
    assert.equal(comparison.body.data.difference, '0.00');
    assert.equal((await call('GET', '/api/admin/dashboard/statistics?from=bad&to=2026-01-01', { token: adminToken })).status, 400);
    assert.equal((await call('GET', '/api/admin/dashboard/sales-comparison?from=2026-02-01', { token: adminToken })).status, 400);
  });

  it('counts only retained paid sales: returned and refunded payments never contribute revenue', async () => {
    await createOrder({ paidAt: new Date('2026-03-01T12:00:00.000Z'), status: 'DELIVERED' });
    await createOrder({ createdAt: new Date('2026-03-02T12:00:00.000Z'), status: 'PENDING' });
    await createOrder({ paidAt: new Date('2026-03-03T12:00:00.000Z'), status: 'DELIVERED', paymentStatus: 'FAILED', paymentRecordStatus: 'FAILED' });
    await createOrder({ paidAt: new Date('2026-03-04T12:00:00.000Z'), status: 'RETURNED' });
    await createOrder({ paidAt: new Date('2026-03-05T12:00:00.000Z'), status: 'DELIVERED', paymentStatus: 'REFUNDED', paymentRecordStatus: 'REFUNDED' });
    await createOrder({ paidAt: new Date('2026-03-06T12:00:00.000Z'), status: 'RETURNED', paymentStatus: 'REFUNDED', paymentRecordStatus: 'REFUNDED' });

    const statistics = await call('GET', '/api/admin/dashboard/statistics?from=2026-03-01&to=2026-03-31&interval=day', { token: adminToken });
    assert.equal(statistics.status, 200);
    assert.equal(statistics.body.data.summary.paidRevenue, '125.00');
    assert.equal(statistics.body.data.summary.paidPaymentCount, 1);
    assert.deepEqual(statistics.body.data.salesChart, [{ date: '2026-03-01', revenue: '125.00', paymentCount: 1 }]);

    const comparison = await call('GET', '/api/admin/dashboard/sales-comparison?from=2026-03-01&to=2026-03-31&compareFrom=2026-04-01&compareTo=2026-04-30', { token: adminToken });
    assert.equal(comparison.status, 200);
    assert.equal(comparison.body.data.current.revenue, '125.00');
    assert.equal(comparison.body.data.comparison.revenue, '0.00');
  });
});
