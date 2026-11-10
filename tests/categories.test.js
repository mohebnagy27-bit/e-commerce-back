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
  TEST_CATEGORY_PREFIX,
  cleanupTestCategories,
  countNonTestCategories,
  createCategoryRecord,
  createProductRecord,
  testCategoryName,
} from './catalogHelpers.js';

describe('Categories API', () => {
  let server;
  let adminToken;
  let customerToken;

  const call = (method, path, { token, body } = {}) =>
    api(server.baseUrl, method, path, { token, body });
  const asAdmin = (method, path, body) => call(method, path, { token: adminToken, body });

  before(async () => {
    server = await startServer();
    await cleanupTestCategories();
    adminToken = signTestAccessToken((await createUser({ role: 'ADMIN' })).user);
    customerToken = signTestAccessToken((await createUser()).user);
  });

  after(async () => {
    await cleanupTestCategories();
    await cleanupTestData();
    await server.close();
    await prisma.$disconnect();
  });

  it('does not seed any categories automatically', async () => {
    assert.equal(await countNonTestCategories(), 0);
  });

  // ------------------------------------------------------------ public
  describe('public endpoints', () => {
    it('lists only active categories with storefront fields only', async () => {
      const active = await createCategoryRecord({ label: 'public-active' });
      const inactive = await createCategoryRecord({ label: 'public-inactive', isActive: false });

      const res = await call('GET', '/api/categories');

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      const list = res.body.data.categories;
      const found = list.find((category) => category.id === active.id);
      assert.ok(found, 'active category must be listed');
      assert.deepEqual(Object.keys(found).sort(), ['description', 'id', 'imageUrl', 'name', 'slug']);
      assert.ok(!list.some((category) => category.id === inactive.id), 'inactive must be hidden');
    });

    it('returns one active category by id', async () => {
      const active = await createCategoryRecord({ label: 'public-one' });

      const res = await call('GET', `/api/categories/${active.id}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.data.category.id, active.id);
      assert.equal(res.body.data.category.isActive, undefined);
    });

    it('returns 404 for inactive and unknown categories, 400 for malformed ids', async () => {
      const inactive = await createCategoryRecord({ label: 'public-hidden', isActive: false });

      const hidden = await call('GET', `/api/categories/${inactive.id}`);
      assert.equal(hidden.status, 404);
      assert.equal(hidden.body.code, 'CATEGORY_NOT_FOUND');

      const unknown = await call('GET', `/api/categories/${randomUUID()}`);
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.code, 'CATEGORY_NOT_FOUND');

      const malformed = await call('GET', '/api/categories/not-a-uuid');
      assert.equal(malformed.status, 400);
      assert.equal(malformed.body.code, 'VALIDATION_ERROR');
    });
  });

  // ------------------------------------------------------------ admin read
  describe('admin listing', () => {
    it('returns all categories, including inactive ones, with product counts', async () => {
      const withProduct = await createCategoryRecord({ label: 'admin-list' });
      const inactive = await createCategoryRecord({ label: 'admin-inactive', isActive: false });
      await createProductRecord(withProduct.id);

      const res = await asAdmin('GET', '/api/admin/categories');

      assert.equal(res.status, 200);
      const list = res.body.data.categories;
      assert.equal(list.find((c) => c.id === withProduct.id).productCount, 1);
      assert.equal(list.find((c) => c.id === inactive.id).isActive, false);

      const onlyInactive = await asAdmin('GET', '/api/admin/categories?isActive=false');
      assert.ok(onlyInactive.body.data.categories.some((c) => c.id === inactive.id));
      assert.ok(!onlyInactive.body.data.categories.some((c) => c.id === withProduct.id));

      const badFilter = await asAdmin('GET', '/api/admin/categories?isActive=maybe');
      assert.equal(badFilter.status, 400);
    });

    it('returns one category by id and 404 for unknown ids', async () => {
      const category = await createCategoryRecord({ label: 'admin-get', isActive: false });

      const found = await asAdmin('GET', `/api/admin/categories/${category.id}`);
      assert.equal(found.status, 200);
      assert.equal(found.body.data.category.id, category.id);

      const unknown = await asAdmin('GET', `/api/admin/categories/${randomUUID()}`);
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.code, 'CATEGORY_NOT_FOUND');
    });
  });

  // ------------------------------------------------------------ create
  describe('creating categories', () => {
    it('creates a category with a normalized name, generated slug and defaults', async () => {
      const name = testCategoryName('create');

      const res = await asAdmin('POST', '/api/admin/categories', { name: `   ${name}   ` });

      assert.equal(res.status, 201);
      const category = res.body.data.category;
      assert.equal(category.name, name);
      assert.equal(category.slug, name);
      assert.equal(category.isActive, true);
      assert.equal(category.sortOrder, 0);
      assert.equal(category.productCount, 0);
      assert.ok(await prisma.category.findUnique({ where: { id: category.id } }));
    });

    it('collapses repeated inner whitespace', async () => {
      const suffix = randomUUID().slice(0, 8);

      const res = await asAdmin('POST', '/api/admin/categories', {
        name: `${TEST_CATEGORY_PREFIX}   spaced    ${suffix}`,
      });

      assert.equal(res.status, 201);
      assert.equal(res.body.data.category.name, `${TEST_CATEGORY_PREFIX} spaced ${suffix}`);
    });

    it('stores an image pair and an explicit slug and sort order', async () => {
      const name = testCategoryName('image');
      const slug = `${name}-custom`;

      const res = await asAdmin('POST', '/api/admin/categories', {
        name,
        slug,
        description: '  Nice things  ',
        sortOrder: 5,
        isActive: false,
        imageUrl: 'https://res.cloudinary.example/image.png',
        imagePublicId: 'categories/image',
      });

      assert.equal(res.status, 201);
      const category = res.body.data.category;
      assert.equal(category.slug, slug);
      assert.equal(category.description, 'Nice things');
      assert.equal(category.sortOrder, 5);
      assert.equal(category.isActive, false);
      assert.equal(category.imagePublicId, 'categories/image');
    });

    it('rejects duplicate names ignoring case and surrounding whitespace', async () => {
      const name = testCategoryName('dup');
      assert.equal((await asAdmin('POST', '/api/admin/categories', { name })).status, 201);

      const duplicate = await asAdmin('POST', '/api/admin/categories', {
        name: `  ${name.toUpperCase()}  `,
      });

      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.code, 'CATEGORY_NAME_TAKEN');
    });

    it('rejects a slug that is already taken', async () => {
      const existing = await createCategoryRecord({ label: 'slug-taken' });

      const res = await asAdmin('POST', '/api/admin/categories', {
        name: testCategoryName('slug-other'),
        slug: existing.slug,
      });

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'CATEGORY_SLUG_TAKEN');
    });

    it('rejects invalid input', async () => {
      const validName = testCategoryName('invalid');
      const invalidBodies = [
        [],
        {},
        { name: '' },
        { name: '    ' },
        { name: 123 },
        { name: 'x'.repeat(101) },
        { name: validName, sortOrder: -1 },
        { name: validName, sortOrder: 1.5 },
        { name: validName, isActive: 'yes' },
        { name: validName, slug: 'Bad Slug!' },
        { name: validName, description: 42 },
        { name: validName, imageUrl: 'https://res.cloudinary.example/a.png' },
        { name: validName, imageUrl: 'http://insecure.example/a.png', imagePublicId: 'a' },
        { name: validName, imageUrl: 'not a url', imagePublicId: 'a' },
      ];

      for (const body of invalidBodies) {
        const res = await asAdmin('POST', '/api/admin/categories', body);
        assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
        assert.equal(res.body.code, 'VALIDATION_ERROR');
      }

      assert.equal(await prisma.category.count({ where: { name: { startsWith: validName } } }), 0);
    });
  });

  // ------------------------------------------------------------ update
  describe('updating categories', () => {
    it('updates fields and keeps the slug stable on rename', async () => {
      const category = await createCategoryRecord({ label: 'update' });
      const newName = testCategoryName('renamed');

      const res = await asAdmin('PATCH', `/api/admin/categories/${category.id}`, {
        name: ` ${newName} `,
        description: 'Updated description',
        sortOrder: 9,
      });

      assert.equal(res.status, 200);
      const updated = res.body.data.category;
      assert.equal(updated.id, category.id);
      assert.equal(updated.name, newName);
      assert.equal(updated.description, 'Updated description');
      assert.equal(updated.sortOrder, 9);
      assert.equal(updated.slug, category.slug);
    });

    it('allows changing only the letter case of its own name', async () => {
      const category = await createCategoryRecord({ label: 'case' });

      const res = await asAdmin('PATCH', `/api/admin/categories/${category.id}`, {
        name: category.name.toUpperCase(),
      });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.category.name, category.name.toUpperCase());
    });

    it('rejects renaming to another category name, ignoring case', async () => {
      const first = await createCategoryRecord({ label: 'rename-a' });
      const second = await createCategoryRecord({ label: 'rename-b' });

      const res = await asAdmin('PATCH', `/api/admin/categories/${second.id}`, {
        name: `  ${first.name.toUpperCase()} `,
      });

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'CATEGORY_NAME_TAKEN');
    });

    it('can set and remove the image', async () => {
      const category = await createCategoryRecord({ label: 'image-update' });

      const set = await asAdmin('PATCH', `/api/admin/categories/${category.id}`, {
        imageUrl: 'https://res.cloudinary.example/new.png',
        imagePublicId: 'categories/new',
      });
      assert.equal(set.status, 200);
      assert.equal(set.body.data.category.imagePublicId, 'categories/new');

      const removed = await asAdmin('PATCH', `/api/admin/categories/${category.id}`, {
        imageUrl: null,
        imagePublicId: null,
      });
      assert.equal(removed.status, 200);
      assert.equal(removed.body.data.category.imageUrl, null);
      assert.equal(removed.body.data.category.imagePublicId, null);
    });

    it('rejects empty and invalid updates', async () => {
      const category = await createCategoryRecord({ label: 'bad-update' });
      const path = `/api/admin/categories/${category.id}`;

      assert.equal((await asAdmin('PATCH', path, {})).status, 400);
      assert.equal((await asAdmin('PATCH', path, { name: '   ' })).status, 400);
      assert.equal((await asAdmin('PATCH', path, { sortOrder: -3 })).status, 400);
      assert.equal((await asAdmin('PATCH', '/api/admin/categories/not-a-uuid', { name: 'x' })).status, 400);
    });

    it('returns 404 when updating an unknown category', async () => {
      const res = await asAdmin('PATCH', `/api/admin/categories/${randomUUID()}`, {
        name: testCategoryName('ghost'),
      });
      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'CATEGORY_NOT_FOUND');
    });
  });

  // ------------------------------------------------------------ activate / deactivate
  describe('activation', () => {
    it('deactivating hides a category from the public API and activating restores it', async () => {
      const category = await createCategoryRecord({ label: 'toggle' });
      const statusPath = `/api/admin/categories/${category.id}/status`;

      const deactivated = await asAdmin('PATCH', statusPath, { isActive: false });
      assert.equal(deactivated.status, 200);
      assert.equal(deactivated.body.data.category.isActive, false);

      const hiddenList = await call('GET', '/api/categories');
      assert.ok(!hiddenList.body.data.categories.some((c) => c.id === category.id));
      assert.equal((await call('GET', `/api/categories/${category.id}`)).status, 404);

      const activated = await asAdmin('PATCH', statusPath, { isActive: true });
      assert.equal(activated.status, 200);

      const visibleList = await call('GET', '/api/categories');
      assert.ok(visibleList.body.data.categories.some((c) => c.id === category.id));
      assert.equal((await call('GET', `/api/categories/${category.id}`)).status, 200);
    });

    it('validates the status body and unknown ids', async () => {
      const category = await createCategoryRecord({ label: 'toggle-invalid' });

      const missing = await asAdmin('PATCH', `/api/admin/categories/${category.id}/status`, {});
      assert.equal(missing.status, 400);

      const wrongType = await asAdmin('PATCH', `/api/admin/categories/${category.id}/status`, {
        isActive: 'false',
      });
      assert.equal(wrongType.status, 400);

      const unknown = await asAdmin('PATCH', `/api/admin/categories/${randomUUID()}/status`, {
        isActive: true,
      });
      assert.equal(unknown.status, 404);
    });
  });

  // ------------------------------------------------------------ delete
  describe('deleting categories', () => {
    it('deletes a category that has no products', async () => {
      const category = await createCategoryRecord({ label: 'delete' });

      const res = await asAdmin('DELETE', `/api/admin/categories/${category.id}`);

      assert.equal(res.status, 200);
      assert.equal(await prisma.category.findUnique({ where: { id: category.id } }), null);
    });

    it('refuses to delete a category that still has products and keeps everything intact', async () => {
      const category = await createCategoryRecord({ label: 'delete-blocked' });
      const product = await createProductRecord(category.id);

      const res = await asAdmin('DELETE', `/api/admin/categories/${category.id}`);

      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'CATEGORY_HAS_PRODUCTS');
      assert.ok(await prisma.category.findUnique({ where: { id: category.id } }));
      assert.ok(await prisma.product.findUnique({ where: { id: product.id } }));
    });

    it('returns 404 for unknown ids and 400 for malformed ids', async () => {
      const unknown = await asAdmin('DELETE', `/api/admin/categories/${randomUUID()}`);
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.code, 'CATEGORY_NOT_FOUND');

      assert.equal((await asAdmin('DELETE', '/api/admin/categories/nope')).status, 400);
    });
  });

  // ------------------------------------------------------------ authorization
  describe('authorization', () => {
    const adminRoutes = (id) => [
      ['GET', '/api/admin/categories'],
      ['POST', '/api/admin/categories', { name: testCategoryName('denied') }],
      ['GET', `/api/admin/categories/${id}`],
      ['PATCH', `/api/admin/categories/${id}`, { description: 'x' }],
      ['PATCH', `/api/admin/categories/${id}/status`, { isActive: false }],
      ['DELETE', `/api/admin/categories/${id}`],
    ];

    it('rejects unauthenticated requests to every admin endpoint', async () => {
      const category = await createCategoryRecord({ label: 'auth-anon' });

      for (const [method, path, body] of adminRoutes(category.id)) {
        const res = await call(method, path, { body });
        assert.equal(res.status, 401, `${method} ${path}`);
      }
      assert.equal((await prisma.category.findUnique({ where: { id: category.id } })).isActive, true);
    });

    it('rejects customers on every admin endpoint without changing data', async () => {
      const category = await createCategoryRecord({ label: 'auth-customer' });

      for (const [method, path, body] of adminRoutes(category.id)) {
        const res = await call(method, path, { token: customerToken, body });
        assert.equal(res.status, 403, `${method} ${path}`);
        assert.equal(res.body.code, 'FORBIDDEN');
      }
      const stored = await prisma.category.findUnique({ where: { id: category.id } });
      assert.ok(stored);
      assert.equal(stored.isActive, true);
      assert.equal(await prisma.category.count({ where: { name: { contains: '-denied-' } } }), 0);
    });
  });
});