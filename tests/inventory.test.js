import { after, before, describe, it } from 'node:test';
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
import { cleanupVariantTestData, createTestProduct, createTestVariant } from './variantHelpers.js';

describe('Inventory management', () => {
  let server;
  let adminToken;
  let customerToken;

  const call = (method, path, { token, body } = {}) =>
    api(server.baseUrl, method, path, { token, body });
  const asAdmin = (method, path, body) => call(method, path, { token: adminToken, body });
  const stockPath = (id) => `/api/admin/variants/${id}/stock`;
  const adjustPath = (id) => `${stockPath(id)}/adjust`;
  const storedStock = async (id) =>
    (await prisma.productVariant.findUnique({ where: { id } })).stockQuantity;

  before(async () => {
    server = await startServer();
    adminToken = signTestAccessToken((await createUser({ role: 'ADMIN' })).user);
    customerToken = signTestAccessToken((await createUser()).user);
  });

  after(async () => {
    await cleanupVariantTestData();
    await cleanupTestData();
    await server.close();
    await prisma.$disconnect();
  });

  describe('reading and setting stock', () => {
    it('returns the current stock', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 7 });

      const res = await asAdmin('GET', stockPath(variant.id));

      assert.equal(res.status, 200);
      assert.equal(res.body.data.stock.variantId, variant.id);
      assert.equal(res.body.data.stock.stockQuantity, 7);
    });

    it('sets the stock when the expected quantity is current', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });

      const res = await asAdmin('PUT', stockPath(variant.id), { quantity: 25, expectedQuantity: 5 });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.stock.stockQuantity, 25);
      assert.equal(await storedStock(variant.id), 25);
    });

    it('can set stock to zero', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });

      const res = await asAdmin('PUT', stockPath(variant.id), { quantity: 0, expectedQuantity: 5 });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.stock.stockQuantity, 0);
    });

    it('rejects a stale expected quantity instead of overwriting newer stock', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });

      const res = await asAdmin('PUT', stockPath(variant.id), { quantity: 99, expectedQuantity: 4 });

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'STOCK_CONFLICT');
      assert.equal(res.body.details.currentQuantity, 5);
      assert.equal(await storedStock(variant.id), 5);
    });

    it('rejects negative, decimal, non-numeric and missing values', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });
      const invalidBodies = [
        { quantity: -1, expectedQuantity: 5 },
        { quantity: 1.5, expectedQuantity: 5 },
        { quantity: '10', expectedQuantity: 5 },
        { quantity: null, expectedQuantity: 5 },
        { quantity: 10_000_000, expectedQuantity: 5 },
        { expectedQuantity: 5 },
        { quantity: 10 },
        { quantity: 10, expectedQuantity: -1 },
        { quantity: 10, expectedQuantity: 2.5 },
        {},
        [],
      ];

      for (const body of invalidBodies) {
        const res = await asAdmin('PUT', stockPath(variant.id), body);
        assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
        assert.equal(res.body.code, 'VALIDATION_ERROR');
      }
      assert.equal(await storedStock(variant.id), 5);
    });
  });

  describe('adjusting stock', () => {
    it('increases and decreases stock and returns the updated value', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });

      const up = await asAdmin('POST', adjustPath(variant.id), { delta: 5 });
      assert.equal(up.status, 200);
      assert.equal(up.body.data.stock.stockQuantity, 10);

      const down = await asAdmin('POST', adjustPath(variant.id), { delta: -3 });
      assert.equal(down.status, 200);
      assert.equal(down.body.data.stock.stockQuantity, 7);
      assert.equal(await storedStock(variant.id), 7);
    });

    it('refuses to take stock below zero', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 2 });

      const res = await asAdmin('POST', adjustPath(variant.id), { delta: -3 });

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'INSUFFICIENT_STOCK');
      assert.equal(res.body.details.availableQuantity, 2);
      assert.equal(await storedStock(variant.id), 2);
    });

    it('allows decreasing exactly to zero', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 2 });

      const res = await asAdmin('POST', adjustPath(variant.id), { delta: -2 });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.stock.stockQuantity, 0);
    });

    it('rejects invalid deltas', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });
      const invalidBodies = [{}, { delta: 0 }, { delta: 1.5 }, { delta: '3' }, { delta: null }, { delta: 10_000_000 }];

      for (const body of invalidBodies) {
        const res = await asAdmin('POST', adjustPath(variant.id), body);
        assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
      }
      assert.equal(await storedStock(variant.id), 5);
    });

    it('lets admins restock an inactive variant', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });
      const inactive = await createTestVariant(product.id, { isActive: false, stockQuantity: 0 });

      const res = await asAdmin('POST', adjustPath(inactive.id), { delta: 4 });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.stock.stockQuantity, 4);
    });
  });

  describe('concurrency', () => {
    it('never oversells: 20 parallel decreases on 10 units succeed exactly 10 times', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 10 });

      const results = await Promise.all(
        Array.from({ length: 20 }, () => asAdmin('POST', adjustPath(variant.id), { delta: -1 }))
      );

      const succeeded = results.filter((r) => r.status === 200);
      const rejected = results.filter((r) => r.status === 409);
      assert.equal(succeeded.length, 10);
      assert.equal(rejected.length, 10);
      assert.ok(rejected.every((r) => r.body.code === 'INSUFFICIENT_STOCK'));
      assert.equal(await storedStock(variant.id), 0);

      // Every success saw its own distinct result: no lost updates.
      const seen = new Set(succeeded.map((r) => r.body.data.stock.stockQuantity));
      assert.equal(seen.size, 10);
    });

    it('does not lose updates: 20 parallel increases add up exactly', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 0 });

      const results = await Promise.all(
        Array.from({ length: 20 }, () => asAdmin('POST', adjustPath(variant.id), { delta: 1 }))
      );

      assert.ok(results.every((r) => r.status === 200));
      assert.equal(await storedStock(variant.id), 20);
      assert.equal(new Set(results.map((r) => r.body.data.stock.stockQuantity)).size, 20);
    });

    it('lets only one of two competing absolute updates win', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });

      const [first, second] = await Promise.all([
        asAdmin('PUT', stockPath(variant.id), { quantity: 50, expectedQuantity: 5 }),
        asAdmin('PUT', stockPath(variant.id), { quantity: 60, expectedQuantity: 5 }),
      ]);

      const statuses = [first.status, second.status].sort();
      assert.deepEqual(statuses, [200, 409]);
      const winner = first.status === 200 ? first : second;
      assert.equal(await storedStock(variant.id), winner.body.data.stock.stockQuantity);
    });

    it('the database itself refuses negative stock', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 1 });

      await assert.rejects(
        prisma.productVariant.update({ where: { id: variant.id }, data: { stockQuantity: -1 } })
      );
      assert.equal(await storedStock(variant.id), 1);
    });
  });

  describe('unknown variants and authorization', () => {
    it('returns 404 VARIANT_NOT_FOUND for unknown variants on every stock operation', async () => {
      const id = randomUUID();
      const requests = [
        ['GET', stockPath(id), undefined],
        ['PUT', stockPath(id), { quantity: 1, expectedQuantity: 0 }],
        ['POST', adjustPath(id), { delta: 1 }],
      ];

      for (const [method, path, body] of requests) {
        const res = await asAdmin(method, path, body);
        assert.equal(res.status, 404, `${method} ${path}`);
        assert.equal(res.body.code, 'VARIANT_NOT_FOUND');
      }
      assert.equal((await asAdmin('GET', stockPath('nope'))).status, 400);
    });

    it('treats archived variants and variants of deleted products as not found', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });
      const archived = await createTestVariant(product.id, {
        isActive: false,
        deletedAt: new Date(),
        stockQuantity: 3,
      });
      const { variant: orphan } = await createTestProduct({ deletedAt: new Date(), isActive: false });

      assert.equal((await asAdmin('POST', adjustPath(archived.id), { delta: 1 })).status, 404);
      assert.equal((await asAdmin('POST', adjustPath(orphan.id), { delta: 1 })).status, 404);
      assert.equal(await storedStock(archived.id), 3);
    });

    it('stops customers and anonymous users from modifying inventory', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });
      const requests = [
        ['PUT', stockPath(variant.id), { quantity: 99, expectedQuantity: 5 }],
        ['POST', adjustPath(variant.id), { delta: 10 }],
      ];

      for (const [method, path, body] of requests) {
        assert.equal((await call(method, path, { token: customerToken, body })).status, 403);
        assert.equal((await call(method, path, { body })).status, 401);
      }
      assert.equal(await storedStock(variant.id), 5);
    });
  });
});