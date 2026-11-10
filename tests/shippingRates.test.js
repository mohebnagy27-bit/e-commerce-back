import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
// The shared helper must be imported before any application or Prisma module.
import {
  api,
  cleanupTestData,
  createUser,
  prisma,
  signTestAccessToken,
  startServer,
} from './helpers.js';
import { cleanupTrackedShippingRates, trackShippingRate } from './catalogHelpers.js';

describe('Shipping rates API', () => {
  let server;
  let adminToken;
  let customerToken;

  const call = (method, path, { token, body } = {}) =>
    api(server.baseUrl, method, path, { token, body });
  const asAdmin = (method, path, body) => call(method, path, { token: adminToken, body });

  async function createRate(governorateCode, cost = '50.00', extra = {}) {
    const res = await asAdmin('POST', '/api/admin/shipping-rates', {
      governorateCode,
      cost,
      ...extra,
    });
    if (res.body?.data?.shippingRate?.id) trackShippingRate(res.body.data.shippingRate.id);
    return res;
  }

  before(async () => {
    server = await startServer();

    // Tests only delete rates they created, so any existing row means this is not a clean test database.
    const existing = await prisma.shippingRate.count();
    if (existing > 0) {
      throw new Error(
        `The test database already contains ${existing} shipping rate(s). ` +
          'Tests never delete rows they did not create. Clear them manually (this must never be your real database).'
      );
    }

    adminToken = signTestAccessToken((await createUser({ role: 'ADMIN' })).user);
    customerToken = signTestAccessToken((await createUser()).user);
  });

  afterEach(async () => {
    await cleanupTrackedShippingRates();
  });

  after(async () => {
    await cleanupTrackedShippingRates();
    await cleanupTestData();
    await server.close();
    await prisma.$disconnect();
  });

  it('starts with no shipping rates (nothing is seeded)', async () => {
    const publicList = await call('GET', '/api/shipping-rates');
    assert.equal(publicList.status, 200);
    assert.deepEqual(publicList.body.data.shippingRates, []);

    const adminList = await asAdmin('GET', '/api/admin/shipping-rates');
    assert.deepEqual(adminList.body.data.shippingRates, []);
  });

  // ------------------------------------------------------------ create
  describe('creating shipping rates', () => {
    it('creates a rate from a governorate code and fills in both names', async () => {
      const res = await createRate('cairo', '45.5');

      assert.equal(res.status, 201);
      const rate = res.body.data.shippingRate;
      assert.equal(rate.code, 'cairo');
      assert.equal(rate.governorateEn, 'Cairo');
      assert.equal(rate.governorateAr, 'القاهرة');
      assert.equal(rate.cost, '45.50');
      assert.equal(rate.isActive, true);

      const stored = await prisma.shippingRate.findUnique({ where: { id: rate.id } });
      assert.equal(stored.cost.toFixed(2), '45.50');
    });

    it('accepts numeric costs, zero cost and an inactive start', async () => {
      const numeric = await createRate('giza', 30);
      assert.equal(numeric.status, 201);
      assert.equal(numeric.body.data.shippingRate.cost, '30.00');

      const free = await createRate('alexandria', '0', { isActive: false });
      assert.equal(free.status, 201);
      assert.equal(free.body.data.shippingRate.cost, '0.00');
      assert.equal(free.body.data.shippingRate.isActive, false);
    });

    it('rejects a duplicate governorate, including when the first rate is inactive', async () => {
      assert.equal((await createRate('suez', '60', { isActive: false })).status, 201);

      const duplicate = await createRate('suez', '70');

      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.code, 'SHIPPING_RATE_ALREADY_EXISTS');
      assert.equal(await prisma.shippingRate.count({ where: { governorateEn: 'Suez' } }), 1);
    });

    it('rejects governorates that are not in the fixed list', async () => {
      const bodies = [
        { cost: '10' },
        { governorateCode: '', cost: '10' },
        { governorateCode: 'atlantis', cost: '10' },
        { governorateCode: 'Cairo Governorate', cost: '10' },
        { governorateCode: 42, cost: '10' },
        { governorate: 'Atlantis', governorateEn: 'Atlantis', cost: '10' },
      ];

      for (const body of bodies) {
        const res = await asAdmin('POST', '/api/admin/shipping-rates', body);
        assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
        assert.equal(res.body.code, 'VALIDATION_ERROR');
      }
      assert.equal(await prisma.shippingRate.count(), 0);
    });

    it('rejects negative or invalid costs', async () => {
      const costs = [-1, '-5', 'abc', '', null, '10.999', 1e21, true, {}, [], '1,5'];

      for (const cost of costs) {
        const res = await asAdmin('POST', '/api/admin/shipping-rates', {
          governorateCode: 'minya',
          cost,
        });
        assert.equal(res.status, 400, `expected 400 for cost ${JSON.stringify(cost)}`);
      }

      const missing = await asAdmin('POST', '/api/admin/shipping-rates', { governorateCode: 'minya' });
      assert.equal(missing.status, 400);
      assert.equal(await prisma.shippingRate.count(), 0);
    });
  });

  // ------------------------------------------------------------ public reads
  describe('public endpoints', () => {
    it('lists only active rates with only the governorate and cost fields', async () => {
      await createRate('cairo', '40');
      await createRate('giza', '35');
      await createRate('luxor', '90', { isActive: false });

      const res = await call('GET', '/api/shipping-rates');

      assert.equal(res.status, 200);
      const rates = res.body.data.shippingRates;
      assert.deepEqual(
        rates.map((rate) => rate.code),
        ['cairo', 'giza']
      );
      assert.deepEqual(Object.keys(rates[0]).sort(), ['code', 'cost', 'governorateAr', 'governorateEn']);
    });

    it('returns the rate for one governorate and hides inactive or missing ones', async () => {
      await createRate('aswan', '120');
      await createRate('qena', '110', { isActive: false });

      const active = await call('GET', '/api/shipping-rates/aswan');
      assert.equal(active.status, 200);
      assert.equal(active.body.data.shippingRate.cost, '120.00');
      assert.equal(active.body.data.shippingRate.governorateEn, 'Aswan');

      const inactive = await call('GET', '/api/shipping-rates/qena');
      assert.equal(inactive.status, 404);
      assert.equal(inactive.body.code, 'SHIPPING_RATE_NOT_FOUND');

      const unconfigured = await call('GET', '/api/shipping-rates/sohag');
      assert.equal(unconfigured.status, 404);

      const invalid = await call('GET', '/api/shipping-rates/atlantis');
      assert.equal(invalid.status, 404);
    });
  });

  // ------------------------------------------------------------ admin reads
  describe('admin reads', () => {
    it('lists all rates including inactive ones', async () => {
      const active = await createRate('cairo', '40');
      const inactive = await createRate('giza', '35', { isActive: false });

      const res = await asAdmin('GET', '/api/admin/shipping-rates');

      assert.equal(res.status, 200);
      const ids = res.body.data.shippingRates.map((rate) => rate.id);
      assert.ok(ids.includes(active.body.data.shippingRate.id));
      assert.ok(ids.includes(inactive.body.data.shippingRate.id));
    });

    it('returns one rate by id', async () => {
      const created = await createRate('damietta', '55');
      const id = created.body.data.shippingRate.id;

      const res = await asAdmin('GET', `/api/admin/shipping-rates/${id}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.data.shippingRate.id, id);
    });

    it('provides the governorate dropdown with configured flags', async () => {
      const before = await asAdmin('GET', '/api/admin/shipping-rates/governorates');
      assert.equal(before.status, 200);
      assert.equal(before.body.data.governorates.length, 27);
      assert.ok(before.body.data.governorates.every((g) => g.configured === false));

      const created = await createRate('cairo', '40');

      const after = await asAdmin('GET', '/api/admin/shipping-rates/governorates');
      const cairo = after.body.data.governorates.find((g) => g.code === 'cairo');
      assert.equal(cairo.configured, true);
      assert.equal(cairo.shippingRateId, created.body.data.shippingRate.id);
      assert.equal(after.body.data.governorates.filter((g) => g.configured).length, 1);
    });
  });

  // ------------------------------------------------------------ update
  describe('updating shipping rates', () => {
    it('updates the existing record in place instead of creating another one', async () => {
      const created = await createRate('cairo', '40');
      const { id } = created.body.data.shippingRate;
      const before = await prisma.shippingRate.findUnique({ where: { id } });
      await new Promise((resolve) => setTimeout(resolve, 20));

      const res = await asAdmin('PATCH', `/api/admin/shipping-rates/${id}`, { cost: '99' });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.shippingRate.id, id);
      assert.equal(res.body.data.shippingRate.cost, '99.00');
      assert.equal(await prisma.shippingRate.count({ where: { governorateEn: 'Cairo' } }), 1);

      const after = await prisma.shippingRate.findUnique({ where: { id } });
      assert.ok(after.updatedAt > before.updatedAt);
      assert.equal(after.createdAt.getTime(), before.createdAt.getTime());
    });

    it('does not allow changing the governorate of an existing rate', async () => {
      const created = await createRate('cairo', '40');
      const { id } = created.body.data.shippingRate;

      const res = await asAdmin('PATCH', `/api/admin/shipping-rates/${id}`, {
        governorateCode: 'giza',
        cost: '41',
      });

      assert.equal(res.status, 400);
      assert.equal(res.body.code, 'GOVERNORATE_IMMUTABLE');
      assert.equal((await prisma.shippingRate.findUnique({ where: { id } })).governorateEn, 'Cairo');
    });

    it('rejects empty updates and invalid costs', async () => {
      const created = await createRate('cairo', '40');
      const path = `/api/admin/shipping-rates/${created.body.data.shippingRate.id}`;

      assert.equal((await asAdmin('PATCH', path, {})).status, 400);
      assert.equal((await asAdmin('PATCH', path, { cost: '-3' })).status, 400);
      assert.equal((await asAdmin('PATCH', path, { cost: 'free' })).status, 400);
      assert.equal((await asAdmin('PATCH', path, { isActive: 'yes' })).status, 400);
      assert.equal(
        (await prisma.shippingRate.findUnique({ where: { id: created.body.data.shippingRate.id } })).cost.toFixed(2),
        '40.00'
      );
    });

    it('activates and deactivates a rate', async () => {
      const created = await createRate('cairo', '40');
      const { id } = created.body.data.shippingRate;
      const statusPath = `/api/admin/shipping-rates/${id}/status`;

      const off = await asAdmin('PATCH', statusPath, { isActive: false });
      assert.equal(off.status, 200);
      assert.equal(off.body.data.shippingRate.isActive, false);
      assert.equal((await call('GET', '/api/shipping-rates/cairo')).status, 404);
      assert.deepEqual((await call('GET', '/api/shipping-rates')).body.data.shippingRates, []);

      const on = await asAdmin('PATCH', statusPath, { isActive: true });
      assert.equal(on.status, 200);
      assert.equal((await call('GET', '/api/shipping-rates/cairo')).status, 200);

      assert.equal((await asAdmin('PATCH', statusPath, {})).status, 400);
    });
  });

  // ------------------------------------------------------------ delete
  describe('deleting shipping rates', () => {
    it('deletes a rate', async () => {
      const created = await createRate('cairo', '40');
      const { id } = created.body.data.shippingRate;

      const res = await asAdmin('DELETE', `/api/admin/shipping-rates/${id}`);

      assert.equal(res.status, 200);
      assert.equal(await prisma.shippingRate.findUnique({ where: { id } }), null);
    });
  });

  // ------------------------------------------------------------ unknown ids
  describe('unknown and malformed ids', () => {
    it('returns 404 SHIPPING_RATE_NOT_FOUND for unknown ids', async () => {
      const id = randomUUID();
      const requests = [
        ['GET', `/api/admin/shipping-rates/${id}`, undefined],
        ['PATCH', `/api/admin/shipping-rates/${id}`, { cost: '10' }],
        ['PATCH', `/api/admin/shipping-rates/${id}/status`, { isActive: false }],
        ['DELETE', `/api/admin/shipping-rates/${id}`, undefined],
      ];

      for (const [method, path, body] of requests) {
        const res = await asAdmin(method, path, body);
        assert.equal(res.status, 404, `${method} ${path}`);
        assert.equal(res.body.code, 'SHIPPING_RATE_NOT_FOUND');
      }
    });

    it('returns 400 for malformed ids', async () => {
      assert.equal((await asAdmin('GET', '/api/admin/shipping-rates/not-a-uuid')).status, 400);
      assert.equal((await asAdmin('DELETE', '/api/admin/shipping-rates/123')).status, 400);
    });
  });

  // ------------------------------------------------------------ authorization
  describe('authorization', () => {
    const adminRoutes = (id) => [
      ['GET', '/api/admin/shipping-rates'],
      ['GET', '/api/admin/shipping-rates/governorates'],
      ['POST', '/api/admin/shipping-rates', { governorateCode: 'sohag', cost: '10' }],
      ['GET', `/api/admin/shipping-rates/${id}`],
      ['PATCH', `/api/admin/shipping-rates/${id}`, { cost: '1' }],
      ['PATCH', `/api/admin/shipping-rates/${id}/status`, { isActive: false }],
      ['DELETE', `/api/admin/shipping-rates/${id}`],
    ];

    it('rejects unauthenticated requests to every admin endpoint', async () => {
      const created = await createRate('cairo', '40');
      const { id } = created.body.data.shippingRate;

      for (const [method, path, body] of adminRoutes(id)) {
        const res = await call(method, path, { body });
        assert.equal(res.status, 401, `${method} ${path}`);
      }
      assert.ok(await prisma.shippingRate.findUnique({ where: { id } }));
    });

    it('rejects customers on every admin endpoint without changing data', async () => {
      const created = await createRate('cairo', '40');
      const { id } = created.body.data.shippingRate;

      for (const [method, path, body] of adminRoutes(id)) {
        const res = await call(method, path, { token: customerToken, body });
        assert.equal(res.status, 403, `${method} ${path}`);
        assert.equal(res.body.code, 'FORBIDDEN');
      }

      const stored = await prisma.shippingRate.findUnique({ where: { id } });
      assert.ok(stored);
      assert.equal(stored.isActive, true);
      assert.equal(stored.cost.toFixed(2), '40.00');
      assert.equal(await prisma.shippingRate.count({ where: { governorateEn: 'Sohag' } }), 0);
    });
  });
});