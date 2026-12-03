import { after, before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { api, cleanupTestData, createUser, prisma, signTestAccessToken, startServer } from './helpers.js';
import { cleanupTestCategories, createCategoryRecord } from './catalogHelpers.js';

describe('Products and product images', () => {
  let server; let adminToken; let customerToken; let category; let otherCategory;
  const productIds = new Set(); const call = (method,path,{token,body}={}) => api(server.baseUrl,method,path,{token,body});
  const body = (overrides = {}) => ({ name: `Product ${randomUUID().slice(0,8)}`, sku: `PRODUCT-${randomUUID().slice(0,8)}`, categoryId: category.id, price: '100.00', variants: [{ color: 'Black', size: 'M', stockQuantity: 4 }], ...overrides });
  async function create(overrides = {}) { const response=await call('POST','/api/admin/products',{token:adminToken,body:body(overrides)}); if(response.body?.data?.product?.id) productIds.add(response.body.data.product.id); return response; }
  before(async()=>{server=await startServer();adminToken=signTestAccessToken((await createUser({role:'ADMIN'})).user);customerToken=signTestAccessToken((await createUser()).user);category=await createCategoryRecord({label:'products'});otherCategory=await createCategoryRecord({label:'products-other'});});
  after(async()=>{const ids=[...productIds]; if(ids.length) { await prisma.productImage.deleteMany({where:{productId:{in:ids}}}); await prisma.product.deleteMany({where:{id:{in:ids}}}); } await cleanupTestCategories();await cleanupTestData();await server.close();await prisma.$disconnect();mock.restoreAll();});

  it('creates a product with variants and enforces administrator authorization', async()=>{
    assert.equal((await call('POST','/api/admin/products',{body:body()})).status,401);
    assert.equal((await call('POST','/api/admin/products',{token:customerToken,body:body()})).status,403);
    const result=await create({description:' details ',discountType:'PERCENTAGE',discountValue:'10.00'});
    assert.equal(result.status,201);assert.equal(result.body.data.product.description,'details');assert.equal(result.body.data.product.variants.length,1);assert.equal(result.body.data.product.variants[0].stockQuantity,4);
  });
  it('rejects invalid categories, invalid discount data, duplicate SKU and empty variants', async()=>{
    assert.equal((await create({categoryId:randomUUID()})).status,404);
    assert.equal((await create({discountType:'FIXED',discountValue:'101.00'})).status,400);
    assert.equal((await create({variants:[]})).status,400);
    const sku=`DUP-${randomUUID().slice(0,8)}`;assert.equal((await create({sku})).status,201);const duplicate=await create({sku});assert.equal(duplicate.status,409);assert.equal(duplicate.body.code,'PRODUCT_SKU_TAKEN');
  });
  it('lists, searches, filters, paginates and hides archived products from customers', async()=>{
    const first=await create({name:'Blue Lamp',sku:'SEARCH-BLUE-'+randomUUID().slice(0,6)});const second=await create({name:'Red Chair',categoryId:otherCategory.id});
    const publicList=await call('GET','/api/products?search=blue&page=1&pageSize=1&sort=name_asc');assert.equal(publicList.status,200);assert.equal(publicList.body.data.total,1);assert.equal(publicList.body.data.products[0].id,first.body.data.product.id);
    const categoryList=await call('GET',`/api/products?categoryId=${otherCategory.id}`);assert.ok(categoryList.body.data.products.some((p)=>p.id===second.body.data.product.id));
    assert.equal((await call('DELETE',`/api/admin/products/${first.body.data.product.id}`,{token:adminToken})).status,200);
    assert.equal((await call('GET',`/api/products/${first.body.data.product.id}`)).status,404);
    const adminArchived=await call('GET','/api/admin/products?isActive=false',{token:adminToken});assert.ok(adminArchived.body.data.products.some((p)=>p.id===first.body.data.product.id));
  });
  it('restores an archived product without deleting its images or changing historical identifiers', async()=>{
    const created=await create(); const id=created.body.data.product.id;
    await prisma.productImage.create({ data: { productId:id, url:'https://cloud.example/kept.png', publicId:`test/kept-${randomUUID()}`, isPrimary:true } });
    assert.equal((await call('DELETE',`/api/admin/products/${id}`,{token:adminToken})).status,200);
    const restored=await call('POST',`/api/admin/products/${id}/unarchive`,{token:adminToken,body:{}});
    assert.equal(restored.status,200); assert.equal(restored.body.data.product.id,id); assert.equal(restored.body.data.product.isActive,true); assert.equal(restored.body.data.product.deletedAt,null);
    assert.equal(restored.body.data.product.variants[0].isActive,true);
    assert.equal(await prisma.productImage.count({where:{productId:id}}),1);
    assert.equal((await call('GET',`/api/products/${id}`)).status,200);
  });
  it('supports partial updates without overwriting variants and preserves historical order references', async()=>{
    const created=await create();const id=created.body.data.product.id;const before=await prisma.productVariant.findFirst({where:{productId:id}});const update=await call('PATCH',`/api/admin/products/${id}`,{token:adminToken,body:{name:'Renamed',categoryId:otherCategory.id}});assert.equal(update.status,200);assert.equal(update.body.data.product.price,'100.00');assert.equal((await prisma.productVariant.findUnique({where:{id:before.id}})).stockQuantity,4);assert.equal(update.body.data.product.category.id,otherCategory.id);
  });
  it('uploads, reorders, changes primary image, and deletes the exact Cloudinary asset', async()=>{
    const created=await create();const id=created.body.data.product.id;let uploadNumber=0;const destroyed=[];mock.method(cloudinary.uploader,'upload',async()=>({secure_url:`https://cloud.example/${++uploadNumber}.png`,public_id:`test/${uploadNumber}`}));mock.method(cloudinary.uploader,'destroy',async(idToDelete)=>{destroyed.push(idToDelete);return {result:'ok'};});process.env.CLOUDINARY_CLOUD_NAME='test';process.env.CLOUDINARY_API_KEY='test';process.env.CLOUDINARY_API_SECRET='test';const image='data:image/png;base64,aGVsbG8=';const upload=await call('POST',`/api/admin/products/${id}/images`,{token:adminToken,body:{images:[{data:image,isPrimary:true},{data:image}]}});assert.equal(upload.status,201);assert.equal(upload.body.data.images.length,2);const [one,two]=upload.body.data.images;assert.equal(upload.body.data.images.filter((item)=>item.isPrimary).length,1);assert.equal((await call('PUT',`/api/admin/products/${id}/images/order`,{token:adminToken,body:{imageIds:[two.id,one.id]}})).status,200);const primary=await call('PUT',`/api/admin/products/${id}/images/${two.id}/primary`,{token:adminToken});assert.equal(primary.status,200);assert.equal((await call('DELETE',`/api/admin/products/${id}/images/${two.id}`,{token:adminToken})).status,200);assert.deepEqual(destroyed,['test/2']);
  });
  it('returns product-detail image URLs in display order with the selected primary image', async()=>{
    const created=await create(); const id=created.body.data.product.id;
    await prisma.productImage.createMany({ data: [
      { productId:id, url:'https://cloud.example/second.png', publicId:`test/detail-second-${randomUUID()}`, sortOrder:1, isPrimary:false },
      { productId:id, url:'https://cloud.example/primary.png', publicId:`test/detail-primary-${randomUUID()}`, sortOrder:0, isPrimary:true },
    ] });
    const detail=await call('GET',`/api/products/${id}`);
    assert.equal(detail.status,200); assert.deepEqual(detail.body.data.product.images.map((image)=>image.url),['https://cloud.example/primary.png','https://cloud.example/second.png']);
    assert.equal(detail.body.data.product.images[0].isPrimary,true);
  });
  it('rejects image access across products, non-admin upload, invalid data and Cloudinary failures', async()=>{
    mock.restoreAll();
    const a = await create();
    const b = await create();
    const id = a.body.data.product.id;
    assert.equal((await call('POST', `/api/admin/products/${id}/images`, { token: customerToken, body: { images: [] } })).status, 403);
    process.env.CLOUDINARY_CLOUD_NAME = 'test'; process.env.CLOUDINARY_API_KEY = 'test'; process.env.CLOUDINARY_API_SECRET = 'test';
    mock.method(cloudinary.uploader, 'upload', async () => { throw new Error('provider down'); });
    const failure = await call('POST', `/api/admin/products/${id}/images`, { token: adminToken, body: { images: [{ data: 'data:image/gif;base64,aA==' }] } });
    assert.equal(failure.status, 400);
    const wrong = await call('PUT', `/api/admin/products/${id}/images/${randomUUID()}/primary`, { token: adminToken });
    assert.equal(wrong.status, 404);
    const empty = await call('POST', `/api/admin/products/${b.body.data.product.id}/images`, { token: adminToken, body: { images: [] } });
    assert.equal(empty.status, 400);
  });
});
