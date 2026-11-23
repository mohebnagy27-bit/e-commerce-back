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
import {
  cleanupVariantTestData,
  createTestOrderForVariant,
  createTestProduct,
  createTestVariant,
} from './variantHelpers.js';

describe('Admin variant management', () => {
  let server;
  let adminToken;
  let customerToken;
  let customerUser;

  const call = (method, path, { token, body } = {}) =>
    api(server.baseUrl, method, path, { token, body });
  const asAdmin = (method, path, body) => call(method, path, { token: adminToken, body });
  const listPath = (productId) => `/api/admin/products/${productId}/variants`;
  const variantPath = (id) => `/api/admin/variants/${id}`;

  before(async () => {
    server = await startServer();
    adminToken = signTestAccessToken((await createUser({ role: 'ADMIN' })).user);
    customerUser = (await createUser()).user;
    customerToken = signTestAccessToken(customerUser);
  });

  after(async () => {
    await cleanupVariantTestData();
    await cleanupTestData();
    await server.close();
    await prisma.$disconnect();
  });

  // ------------------------------------------------------------ create
  describe('creating variants', () => {
    it('creates a variant with normalized options, price override and stock', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });

      const res = await asAdmin('POST', listPath(product.id), {
        color: '  Black ',
        size: 'Small',
        stockQuantity: 10,
        priceOverride: '120.5',
        sku: `ZZTEST-V-SKU-${randomUUID().slice(0, 8)}`,
      });

      assert.equal(res.status, 201);
      const variant = res.body.data.variant;
      assert.equal(variant.productId, product.id);
      assert.equal(variant.color, 'Black');
      assert.equal(variant.size, 'Small');
      assert.equal(variant.stockQuantity, 10);
      assert.equal(variant.priceOverride, '120.50');
      assert.equal(variant.price, '120.50');
      assert.equal(variant.isActive, true);
    });

    it('creates the default variant when no options are given and inherits the product price', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false, price: '100.00' });

      const res = await asAdmin('POST', listPath(product.id), {});

      assert.equal(res.status, 201);
      assert.equal(res.body.data.variant.color, 'Default');
      assert.equal(res.body.data.variant.size, 'One Size');
      assert.equal(res.body.data.variant.priceOverride, null);
      assert.equal(res.body.data.variant.price, '100.00');
      assert.equal(res.body.data.variant.stockQuantity, 0);
    });

    it('rejects duplicate color/size combinations ignoring case and whitespace', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });
      assert.equal(
        (await asAdmin('POST', listPath(product.id), { color: 'Black', size: 'Small' })).status,
        201
      );

      const duplicate = await asAdmin('POST', listPath(product.id), {
        color: '  BLACK ',
        size: 'small',
      });

      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.code, 'VARIANT_ALREADY_EXISTS');
    });

    it('enforces the normalized uniqueness and the deleted/inactive rule in the database', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });
      await createTestVariant(product.id, { color: 'Red', size: 'M' });

      await assert.rejects(createTestVariant(product.id, { color: 'RED', size: ' m ' }));
      await assert.rejects(
        createTestVariant(product.id, { color: 'Blue', size: 'M', isActive: true, deletedAt: new Date() })
      );
    });

    it('rejects a duplicate variant SKU', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });
      const sku = `ZZTEST-V-SKU-${randomUUID().slice(0, 8)}`;
      assert.equal((await asAdmin('POST', listPath(product.id), { color: 'A', size: 'S', sku })).status, 201);

      const res = await asAdmin('POST', listPath(product.id), { color: 'B', size: 'S', sku });

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'VARIANT_SKU_TAKEN');
    });

    it('rejects invalid input', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });
      const invalidBodies = [
        [],
        { color: '' },
        { color: '   ' },
        { color: 42 },
        { size: 'x'.repeat(51) },
        { priceOverride: -1 },
        { priceOverride: 'abc' },
        { priceOverride: '10.999' },
        { stockQuantity: -1 },
        { stockQuantity: 1.5 },
        { stockQuantity: '5' },
        { stockQuantity: 10_000_000 },
        { isActive: 'yes' },
        { sku: 'bad sku!' },
      ];

      for (const body of invalidBodies) {
        const res = await asAdmin('POST', listPath(product.id), body);
        assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
        assert.equal(res.body.code, 'VALIDATION_ERROR');
      }
      assert.equal(await prisma.productVariant.count({ where: { productId: product.id } }), 0);
    });

    it('rejects nonexistent, deleted and inactive products, and malformed product ids', async () => {
      const unknown = await asAdmin('POST', listPath(randomUUID()), {});
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.code, 'PRODUCT_NOT_FOUND');

      const { product: deleted } = await createTestProduct({ deletedAt: new Date(), isActive: false });
      const deletedRes = await asAdmin('POST', listPath(deleted.id), { color: 'X', size: 'Y' });
      assert.equal(deletedRes.status, 404);
      assert.equal(deletedRes.body.code, 'PRODUCT_NOT_FOUND');

      const { product: inactive } = await createTestProduct({ isActive: false });
      const inactiveRes = await asAdmin('POST', listPath(inactive.id), { color: 'X', size: 'Y' });
      assert.equal(inactiveRes.status, 409);
      assert.equal(inactiveRes.body.code, 'PRODUCT_INACTIVE');

      const malformed = await asAdmin('POST', listPath('not-a-uuid'), {});
      assert.equal(malformed.status, 400);
      assert.equal(malformed.body.code, 'VALIDATION_ERROR');
    });
  });

  // ------------------------------------------------------------ read
  describe('reading variants', () => {
    it('lists the variants of a product and hides deleted ones unless requested', async () => {
      const { product, variant } = await createTestProduct();
      const extra = await createTestVariant(product.id, { color: 'Black', size: 'S' });
      const archived = await createTestVariant(product.id, {
        color: 'Gone',
        size: 'S',
        isActive: false,
        deletedAt: new Date(),
      });

      const res = await asAdmin('GET', listPath(product.id));
      assert.equal(res.status, 200);
      const ids = res.body.data.variants.map((v) => v.id);
      assert.ok(ids.includes(variant.id) && ids.includes(extra.id));
      assert.ok(!ids.includes(archived.id));

      const withDeleted = await asAdmin('GET', `${listPath(product.id)}?includeDeleted=true`);
      assert.ok(withDeleted.body.data.variants.some((v) => v.id === archived.id));

      assert.equal((await asAdmin('GET', `${listPath(product.id)}?includeDeleted=maybe`)).status, 400);
    });

    it('returns 404 when listing variants of an unknown product', async () => {
      const res = await asAdmin('GET', listPath(randomUUID()));
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'PRODUCT_NOT_FOUND');
    });

    it('returns one variant, 404 for unknown or soft-deleted ones, 400 for malformed ids', async () => {
      const { product, variant } = await createTestProduct();
      const archived = await createTestVariant(product.id, {
        color: 'Gone',
        size: 'S',
        isActive: false,
        deletedAt: new Date(),
      });

      const found = await asAdmin('GET', variantPath(variant.id));
      assert.equal(found.status, 200);
      assert.equal(found.body.data.variant.id, variant.id);
      assert.equal(found.body.data.variant.price, '100.00');

      const unknown = await asAdmin('GET', variantPath(randomUUID()));
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.code, 'VARIANT_NOT_FOUND');

      assert.equal((await asAdmin('GET', variantPath(archived.id))).status, 404);
      assert.equal((await asAdmin('GET', variantPath('nope'))).status, 400);
    });
  });

  // ------------------------------------------------------------ update
  describe('updating variants', () => {
    it('updates options, price override and SKU, and can clear the override', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });
      const variant = await createTestVariant(product.id, { color: 'Red', size: 'M' });

      const updated = await asAdmin('PATCH', variantPath(variant.id), {
        color: 'Crimson',
        size: 'L',
        priceOverride: '150',
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.body.data.variant.color, 'Crimson');
      assert.equal(updated.body.data.variant.priceOverride, '150.00');
      assert.equal(updated.body.data.variant.price, '150.00');

      const cleared = await asAdmin('PATCH', variantPath(variant.id), { priceOverride: null });
      assert.equal(cleared.status, 200);
      assert.equal(cleared.body.data.variant.priceOverride, null);
      assert.equal(cleared.body.data.variant.price, '100.00');
    });

    it('rejects updates that create a duplicate combination', async () => {
      const { product } = await createTestProduct({ withDefaultVariant: false });
      await createTestVariant(product.id, { color: 'Red', size: 'M' });
      const other = await createTestVariant(product.id, { color: 'Red', size: 'L' });

      const res = await asAdmin('PATCH', variantPath(other.id), { size: ' m ' });

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'VARIANT_ALREADY_EXISTS');
    });

    it('refuses to change stock through the update endpoint', async () => {
      const { variant } = await createTestProduct({ stockQuantity: 5 });

      const res = await asAdmin('PATCH', variantPath(variant.id), { stockQuantity: 99 });

      assert.equal(res.status, 400);
      assert.equal((await prisma.productVariant.findUnique({ where: { id: variant.id } })).stockQuantity, 5);
    });

    it('rejects empty and invalid updates, and unknown variants', async () => {
      const { variant } = await createTestProduct();
      const path = variantPath(variant.id);

      assert.equal((await asAdmin('PATCH', path, {})).status, 400);
      assert.equal((await asAdmin('PATCH', path, { priceOverride: '-1' })).status, 400);
      assert.equal((await asAdmin('PATCH', path, { color: '  ' })).status, 400);

      const unknown = await asAdmin('PATCH', variantPath(randomUUID()), { color: 'X' });
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.code, 'VARIANT_NOT_FOUND');
    });

    it('does not allow modifying variants of a deleted product', async () => {
      const { variant } = await createTestProduct({ deletedAt: new Date(), isActive: false });

      const res = await asAdmin('PATCH', variantPath(variant.id), { color: 'X' });

      assert.equal(res.status, 404);
    });
  });

  // ------------------------------------------------------------ activate / deactivate
  describe('activation', () => {
    it('activates and deactivates a variant', async () => {
      const { variant } = await createTestProduct();
      const path = `${variantPath(variant.id)}/status`;

      const off = await asAdmin('PATCH', path, { isActive: false });
      assert.equal(off.status, 200);
      assert.equal(off.body.data.variant.isActive, false);

      const on = await asAdmin('PATCH', path, { isActive: true });
      assert.equal(on.status, 200);
      assert.equal(on.body.data.variant.isActive, true);

      assert.equal((await asAdmin('PATCH', path, {})).status, 400);
      assert.equal((await asAdmin('PATCH', path, { isActive: 'no' })).status, 400);
      assert.equal(
        (await asAdmin('PATCH', `${variantPath(randomUUID())}/status`, { isActive: true })).status,
        404
      );
    });
  });

  // ------------------------------------------------------------ delete
  describe('deleting variants', () => {
    it('never deletes the last remaining variant', async () => {
      const { variant } = await createTestProduct();

      const res = await asAdmin('DELETE', variantPath(variant.id));

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'LAST_VARIANT');
      assert.ok(await prisma.productVariant.findUnique({ where: { id: variant.id } }));
    });

    it('physically deletes an unreferenced variant when another one remains', async () => {
      const { product } = await createTestProduct();
      const extra = await createTestVariant(product.id, { color: 'Black', size: 'S' });

      const res = await asAdmin('DELETE', variantPath(extra.id));

      assert.equal(res.status, 200);
      assert.equal(res.body.data.mode, 'hard');
      assert.equal(await prisma.productVariant.findUnique({ where: { id: extra.id } }), null);
    });

    it('archives a variant referenced by an order and preserves the order history', async () => {
      const { product, variant } = await createTestProduct();
      const other = await createTestVariant(product.id, { color: 'Black', size: 'S' });
      const order = await createTestOrderForVariant(customerUser.id, product, variant);

      const res = await asAdmin('DELETE', variantPath(variant.id));

      assert.equal(res.status, 200);
      assert.equal(res.body.data.mode, 'soft');

      const stored = await prisma.productVariant.findUnique({ where: { id: variant.id } });
      assert.ok(stored.deletedAt);
      assert.equal(stored.isActive, false);

      const item = await prisma.orderItem.findFirst({ where: { orderId: order.id } });
      assert.equal(item.variantId, variant.id);
      assert.equal(item.color, variant.color);
      assert.equal(item.productName, product.name);

      // Archived variants disappear from admin reads and no longer count as remaining.
      assert.equal((await asAdmin('GET', variantPath(variant.id))).status, 404);
      assert.equal((await asAdmin('DELETE', variantPath(variant.id))).status, 404);
      const lastOne = await asAdmin('DELETE', variantPath(other.id));
      assert.equal(lastOne.status, 409);
      assert.equal(lastOne.body.code, 'LAST_VARIANT');
    });

    it('blocks recreating an archived combination and allows restoring it', async () => {
      const { product, variant } = await createTestProduct();
      await createTestVariant(product.id, { color: 'Black', size: 'S' });
      await createTestOrderForVariant(customerUser.id, product, variant);
      assert.equal((await asAdmin('DELETE', variantPath(variant.id))).status, 200);

      const recreate = await asAdmin('POST', listPath(product.id), {
        color: variant.color,
        size: variant.size,
      });
      assert.equal(recreate.status, 409);
      assert.equal(recreate.body.code, 'VARIANT_ALREADY_EXISTS');
      assert.equal(recreate.body.details.deleted, true);
      assert.equal(recreate.body.details.variantId, variant.id);

      const restored = await asAdmin('POST', `${variantPath(variant.id)}/restore`);
      assert.equal(restored.status, 200);
      assert.equal(restored.body.data.variant.deletedAt, null);
      assert.equal(restored.body.data.variant.isActive, false);

      const again = await asAdmin('POST', `${variantPath(variant.id)}/restore`);
      assert.equal(again.status, 409);
      assert.equal(again.body.code, 'VARIANT_NOT_DELETED');

      const activated = await asAdmin('PATCH', `${variantPath(variant.id)}/status`, { isActive: true });
      assert.equal(activated.status, 200);
    });

    it('returns 404 for unknown variants and 400 for malformed ids', async () => {
      assert.equal((await asAdmin('DELETE', variantPath(randomUUID()))).status, 404);
      assert.equal((await asAdmin('DELETE', variantPath('nope'))).status, 400);
    });
  });

  // ------------------------------------------------------------ authorization
  describe('authorization', () => {
    const routes = (productId, id) => [
      ['GET', listPath(productId)],
      ['POST', listPath(productId), { color: 'Denied', size: 'Denied' }],
      ['GET', variantPath(id)],
      ['PATCH', variantPath(id), { color: 'Denied' }],
      ['PATCH', `${variantPath(id)}/status`, { isActive: false }],
      ['POST', `${variantPath(id)}/restore`],
      ['GET', `${variantPath(id)}/stock`],
      ['PUT', `${variantPath(id)}/stock`, { quantity: 99, expectedQuantity: 5 }],
      ['POST', `${variantPath(id)}/stock/adjust`, { delta: 5 }],
      ['DELETE', variantPath(id)],
    ];

    it('rejects unauthenticated requests to every endpoint', async () => {
      const { product, variant } = await createTestProduct();

      for (const [method, path, body] of routes(product.id, variant.id)) {
        const res = await call(method, path, { body });
        assert.equal(res.status, 401, `${method} ${path}`);
      }
    });

    it('rejects customers on every endpoint without changing any data', async () => {
      const { product, variant } = await createTestProduct({ stockQuantity: 5 });

      for (const [method, path, body] of routes(product.id, variant.id)) {
        const res = await call(method, path, { token: customerToken, body });
        assert.equal(res.status, 403, `${method} ${path}`);
        assert.equal(res.body.code, 'FORBIDDEN');
      }

      const stored = await prisma.productVariant.findUnique({ where: { id: variant.id } });
      assert.ok(stored);
      assert.equal(stored.stockQuantity, 5);
      assert.equal(stored.isActive, true);
      assert.equal(stored.color, 'Default');
      assert.equal(await prisma.productVariant.count({ where: { productId: product.id } }), 1);
    });
  });
});