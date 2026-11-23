import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api, cleanupTestData, createUser, prisma, signTestAccessToken, startServer } from './helpers.js';
import { cleanupVariantTestData, createTestProduct } from './variantHelpers.js';

describe('Saved customer address', () => {
  let server;
  let customer;
  let other;
  let token;
  let otherToken;
  let cairoRateId;
  const orderIds = new Set();
  const address = (overrides = {}) => ({ fullName: 'Mona Ali', phone: '01012345678', governorateCode: 'cairo', city: 'Cairo', area: 'Nasr City', street: 'Street', buildingNumber: '12', ...overrides });
  const call = (method, path, { token: accessToken, body } = {}) => api(server.baseUrl, method, path, { token: accessToken, body });

  before(async () => {
    server = await startServer();
    customer = (await createUser()).user;
    other = (await createUser()).user;
    token = signTestAccessToken(customer);
    otherToken = signTestAccessToken(other);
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

  it('returns null before an address is saved and protects the endpoint', async () => {
    assert.equal((await call('GET', '/api/addresses/me')).status, 401);
    const response = await call('GET', '/api/addresses/me', { token });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.address, null);
  });

  it('creates and replaces one customer-owned saved address', async () => {
    const first = await call('PUT', '/api/addresses/me', { token, body: address() });
    assert.equal(first.status, 200);
    assert.equal(first.body.data.address.governorateCode, 'cairo');
    const second = await call('PUT', '/api/addresses/me', { token, body: address({ city: 'Giza', apartmentNumber: '7' }) });
    assert.equal(second.status, 200);
    assert.equal((await prisma.address.count({ where: { userId: customer.id, isDefault: true } })), 1);
    assert.equal((await call('GET', '/api/addresses/me', { token })).body.data.address.city, 'Giza');
    assert.equal((await call('GET', '/api/addresses/me', { token: otherToken })).body.data.address, null);
  });

  it('updates the saved address after a successful checkout without changing the order snapshot', async () => {
    const { product, variant } = await createTestProduct({ stockQuantity: 3 });
    const checkoutAddress = address({ city: 'Alexandria', area: 'Smouha' });
    const response = await call('POST', '/api/orders/checkout', { token, body: { checkoutKey: randomUUID(), paymentMethod: 'CASH_ON_DELIVERY', items: [{ productId: product.id, variantId: variant.id, quantity: 1 }], deliveryAddress: checkoutAddress } });
    assert.equal(response.status, 201);
    const orderId = response.body.data.order.id;
    orderIds.add(orderId);
    assert.equal((await call('GET', '/api/addresses/me', { token })).body.data.address.city, 'Alexandria');
    await call('PUT', '/api/addresses/me', { token, body: address({ city: 'Cairo', area: 'Maadi' }) });
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    assert.equal(order.shippingCity, 'Alexandria');
    assert.equal(order.shippingArea, 'Smouha');
  });

  it('does not save an address when checkout validation fails', async () => {
    const before = await prisma.address.findFirst({ where: { userId: other.id, isDefault: true } });
    const response = await call('POST', '/api/orders/checkout', { token: otherToken, body: { checkoutKey: randomUUID(), paymentMethod: 'CASH_ON_DELIVERY', items: [], deliveryAddress: address({ city: 'Should Not Save' }) } });
    assert.equal(response.status, 400);
    assert.equal(await prisma.address.findFirst({ where: { userId: other.id, isDefault: true } }), before);
  });
});
