import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import {
  api,
  cleanupTestData,
  createUser,
  prisma,
  signTestAccessToken,
  startServer,
} from './helpers.js';

const runRealCloudinaryTests = process.env.RUN_REAL_CLOUDINARY_TESTS === 'true';
const suffix = randomUUID().slice(0, 12);
const productIds = new Set();
const categoryName = `zz-cloudinary-real-${suffix}`;

const images = {
  jpeg: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AR//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AR//2Q==',
  png: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6AAAAAElFTkSuQmCC',
  webp: 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
};

describe('Real Cloudinary product-image integration', { skip: !runRealCloudinaryTests }, () => {
  let server;
  let adminToken;
  let category;

  const call = (method, path, { token = adminToken, body } = {}) => api(server.baseUrl, method, path, { token, body });
  const productBody = (label) => ({
    name: `Cloudinary real ${label} ${suffix}`,
    sku: `CLOUD-REAL-${label}-${suffix}`,
    categoryId: category.id,
    price: '10.00',
    variants: [{ color: 'Test', size: 'One', stockQuantity: 1 }],
  });
  async function createProduct(label) {
    const response = await call('POST', '/api/admin/products', { body: productBody(label) });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    productIds.add(response.body.data.product.id);
    return response.body.data.product;
  }
  async function assertCloudAssetExists(publicId) {
    const resource = await cloudinary.api.resource(publicId, { resource_type: 'image' });
    assert.equal(resource.public_id, publicId);
    assert.ok(resource.secure_url.startsWith('https://'));
  }
  async function assertCloudAssetRemoved(publicId) {
    await assert.rejects(
      cloudinary.api.resource(publicId, { resource_type: 'image' }),
      (error) => (error?.http_code ?? error?.error?.http_code) === 404
    );
  }

  before(async () => {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    const ping = await cloudinary.api.ping();
    assert.equal(ping.status, 'ok');
    server = await startServer();
    adminToken = signTestAccessToken((await createUser({ role: 'ADMIN' })).user);
    category = await prisma.category.create({ data: { name: categoryName, slug: categoryName } });
  });

  after(async () => {
    const ids = [...productIds];
    const rows = ids.length
      ? await prisma.productImage.findMany({ where: { productId: { in: ids } } })
      : [];
    const destroyed = await Promise.all(rows.map((image) => cloudinary.uploader.destroy(image.publicId, { resource_type: 'image', invalidate: true })));
    assert.ok(destroyed.every((result) => result.result === 'ok' || result.result === 'not found'));
    await Promise.all(rows.map((image) => assertCloudAssetRemoved(image.publicId)));
    if (ids.length) {
      await prisma.productImage.deleteMany({ where: { productId: { in: ids } } });
      await prisma.product.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.category.deleteMany({ where: { id: category?.id } });
    assert.equal(await prisma.productImage.count({ where: { productId: { in: ids } } }), 0);
    assert.equal(await prisma.product.count({ where: { id: { in: ids } } }), 0);
    assert.equal(await prisma.category.count({ where: { id: category?.id } }), 0);
    await cleanupTestData();
    await server?.close();
    await prisma.$disconnect();
  });

  it('uploads JPEG, PNG, and WebP images; stores them; reorders and changes primary', async () => {
    const product = await createProduct('three-formats');
    const uploaded = await call('POST', `/api/admin/products/${product.id}/images`, {
      body: { images: [
        { data: images.jpeg, isPrimary: true },
        { data: images.png },
        { data: images.webp },
      ] },
    });
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    assert.equal(uploaded.body.data.images.length, 3);
    assert.equal(uploaded.body.data.images.filter((image) => image.isPrimary).length, 1);

    const stored = await prisma.productImage.findMany({ where: { productId: product.id }, orderBy: { sortOrder: 'asc' } });
    assert.equal(stored.length, 3);
    assert.ok(stored.every((image) => image.productId === product.id && image.publicId && image.url.startsWith('https://')));
    await Promise.all(stored.map((image) => assertCloudAssetExists(image.publicId)));

    const reorderedIds = [stored[2].id, stored[1].id, stored[0].id];
    const reordered = await call('PUT', `/api/admin/products/${product.id}/images/order`, { body: { imageIds: reorderedIds } });
    assert.equal(reordered.status, 200, JSON.stringify(reordered.body));
    assert.deepEqual(reordered.body.data.images.map((image) => image.id), reorderedIds);

    const primary = await call('PUT', `/api/admin/products/${product.id}/images/${stored[1].id}/primary`);
    assert.equal(primary.status, 200, JSON.stringify(primary.body));
    const primaryRows = await prisma.productImage.findMany({ where: { productId: product.id } });
    assert.equal(primaryRows.filter((image) => image.isPrimary).length, 1);
    assert.equal(primaryRows.find((image) => image.isPrimary).id, stored[1].id);
  });

  it('deletes only the selected asset and preserves other product images when archived', async () => {
    const first = await createProduct('delete-source');
    const second = await createProduct('archive-target');
    assert.equal((await call('POST', `/api/admin/products/${first.id}/images`, { body: { images: [{ data: images.png }, { data: images.webp }] } })).status, 201);
    assert.equal((await call('POST', `/api/admin/products/${second.id}/images`, { body: { images: [{ data: images.jpeg }] } })).status, 201);
    const firstImages = await prisma.productImage.findMany({ where: { productId: first.id }, orderBy: { sortOrder: 'asc' } });
    const secondImage = await prisma.productImage.findFirstOrThrow({ where: { productId: second.id } });

    const deletion = await call('DELETE', `/api/admin/products/${first.id}/images/${firstImages[0].id}`);
    assert.equal(deletion.status, 200, JSON.stringify(deletion.body));
    assert.equal(await prisma.productImage.findUnique({ where: { id: firstImages[0].id } }), null);
    await assertCloudAssetRemoved(firstImages[0].publicId);
    await assertCloudAssetExists(firstImages[1].publicId);
    await assertCloudAssetExists(secondImage.publicId);

    const archived = await call('DELETE', `/api/admin/products/${second.id}`);
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    assert.ok(await prisma.productImage.findUnique({ where: { id: secondImage.id } }));
    await assertCloudAssetExists(secondImage.publicId);
  });

  it('keeps format, size, and product-boundary restrictions enforced', async () => {
    const first = await createProduct('restrictions-a');
    const second = await createProduct('restrictions-b');
    assert.equal((await call('POST', `/api/admin/products/${first.id}/images`, { body: { images: [{ data: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }] } })).status, 400);
    const oversized = `data:image/png;base64,${'A'.repeat(Math.ceil((5 * 1024 * 1024 + 1) / 3) * 4)}`;
    assert.equal((await call('POST', `/api/admin/products/${first.id}/images`, { body: { images: [{ data: oversized }] } })).status, 400);
    assert.equal((await call('POST', `/api/admin/products/${first.id}/images`, { body: { images: [{ data: images.png }] } })).status, 201);
    const image = await prisma.productImage.findFirstOrThrow({ where: { productId: first.id } });
    assert.equal((await call('PUT', `/api/admin/products/${second.id}/images/${image.id}/primary`)).status, 404);
    assert.equal((await call('DELETE', `/api/admin/products/${second.id}/images/${image.id}`)).status, 404);
    await assertCloudAssetExists(image.publicId);
  });
});
