import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { destroyProductImage, uploadProductImage } from '../../config/cloudinary.js';

const include = { category: { select: { id: true, name: true, slug: true } }, images: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }, variants: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, include: { product: { select: { price: true } } } }, _count: { select: { orderItems: { where: { order: { status: { notIn: ['CANCELLED', 'RETURNED'] } } } } } } };
const notFound = () => new AppError('Product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });
const imageNotFound = () => new AppError('Product image not found.', 404, { code: 'PRODUCT_IMAGE_NOT_FOUND' });
const conflict = (m, code = 'PRODUCT_CONFLICT') => new AppError(m, 409, { code });
const slugify = (value) => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
const orderBy = { newest: [{ createdAt: 'desc' }, { id: 'desc' }], price_asc: [{ price: 'asc' }, { id: 'asc' }], price_desc: [{ price: 'desc' }, { id: 'asc' }], name_asc: [{ name: 'asc' }, { id: 'asc' }] };
async function category(id) { const row = await prisma.category.findUnique({ where: { id }, select: { id: true, isActive: true } }); if (!row) throw new AppError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' }); return row; }
function assertDiscount(product) { if (product.discountType == null && product.discountValue == null) return; if (!product.discountType || product.discountValue == null || (product.discountType === 'PERCENTAGE' && new Prisma.Decimal(product.discountValue).gt(100)) || (product.discountType === 'FIXED' && new Prisma.Decimal(product.discountValue).gt(product.price))) throw new AppError('Discount is invalid for this price.', 400, { code: 'VALIDATION_ERROR' }); }
export async function listPublic(input) { const where = { isActive: true, deletedAt: null, ...(input.categoryId ? { categoryId: input.categoryId } : {}), ...(input.search ? { OR: [{ name: { contains: input.search, mode: 'insensitive' } }, { sku: { contains: input.search, mode: 'insensitive' } }] } : {}) }; const [items, total] = await Promise.all([prisma.product.findMany({ where, include, orderBy: orderBy[input.sort], skip: (input.page - 1) * input.pageSize, take: input.pageSize }), prisma.product.count({ where })]); return { items, total }; }
export async function listAdmin(input) { const where = { ...(input.isActive === undefined ? {} : { isActive: input.isActive }), ...(input.categoryId ? { categoryId: input.categoryId } : {}), ...(input.search ? { OR: [{ name: { contains: input.search, mode: 'insensitive' } }, { sku: { contains: input.search, mode: 'insensitive' } }] } : {}) }; const [items, total] = await Promise.all([prisma.product.findMany({ where, include, orderBy: orderBy[input.sort], skip: (input.page - 1) * input.pageSize, take: input.pageSize }), prisma.product.count({ where })]); return { items, total }; }
export async function getPublic(id) { const product = await prisma.product.findFirst({ where: { id, isActive: true, deletedAt: null }, include }); if (!product) throw notFound(); return product; }
export async function getAdmin(id) { const product = await prisma.product.findUnique({ where: { id }, include }); if (!product) throw notFound(); return product; }
export async function createProduct(input) {
  await category(input.categoryId);
  assertDiscount(input);
  const { images = [], ...productInput } = input;
  const uploaded = [];
  try {
    for (const image of images ?? []) uploaded.push(await uploadProductImage(dataUri(image?.data)));
    const primaryIndex = images.findIndex((image) => image?.isPrimary);
    const slug = `${slugify(productInput.name) || 'product'}-${randomBytes(3).toString('hex')}`;
    return await prisma.product.create({
      data: {
        ...productInput,
        slug,
        variants: { create: productInput.variants },
        images: uploaded.length ? { create: uploaded.map((image, index) => ({ url: image.secure_url, publicId: image.public_id, sortOrder: index, isPrimary: primaryIndex >= 0 ? primaryIndex === index : index === 0 })) } : undefined,
      },
      include,
    });
  } catch (error) {
    await Promise.allSettled(uploaded.map((image) => destroyProductImage(image.public_id)));
    if (error?.code === 'P2002') throw conflict('A product with this SKU already exists.', 'PRODUCT_SKU_TAKEN');
    throw error;
  }
}
export async function updateProduct(id, changes) { const current = await getAdmin(id); if (changes.categoryId) await category(changes.categoryId); const candidate = { ...current, ...changes }; assertDiscount(candidate); try { return await prisma.product.update({ where: { id }, data: changes, include }); } catch (error) { if (error?.code === 'P2002') throw conflict('A product with this SKU already exists.', 'PRODUCT_SKU_TAKEN'); throw error; } }
export async function archiveProduct(id) { await getAdmin(id); return prisma.$transaction(async (tx) => tx.product.update({ where: { id }, data: { isActive: false, deletedAt: new Date(), variants: { updateMany: { where: { deletedAt: null }, data: { isActive: false } } } }, include })); }
export async function unarchiveProduct(id) {
  await getAdmin(id);
  // Earlier archive operations deactivated each non-deleted variant with the product.
  // Restore those variants together so the restored product can actually be purchased;
  // soft-deleted variants are deliberately left untouched to preserve order history.
  return prisma.product.update({
    where: { id },
    data: {
      isActive: true,
      deletedAt: null,
      variants: { updateMany: { where: { deletedAt: null }, data: { isActive: true } } },
    },
    include,
  });
}
function dataUri(value) { if (typeof value !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(value)) throw new AppError('Images must be JPEG, PNG, or WebP data URIs.', 400, { code: 'VALIDATION_ERROR' }); const bytes = Buffer.byteLength(value.slice(value.indexOf(',') + 1), 'base64'); if (bytes > 5 * 1024 * 1024) throw new AppError('Each image must be at most 5 MB.', 400, { code: 'VALIDATION_ERROR' }); return value; }
export async function uploadImages(productId, images) { await getAdmin(productId); if (!Array.isArray(images) || !images.length || images.length > 10) throw new AppError('images must contain 1 to 10 images.', 400, { code: 'VALIDATION_ERROR' }); const uploaded = []; try { for (const item of images) uploaded.push(await uploadProductImage(dataUri(item?.data))); } catch (error) { await Promise.allSettled(uploaded.map((item) => destroyProductImage(item.public_id))); throw error; } try { return await prisma.$transaction(async (tx) => { const max = await tx.productImage.aggregate({ where: { productId }, _max: { sortOrder: true } }); const existingPrimary = await tx.productImage.count({ where: { productId, isPrimary: true } }); const primaryIndex = images.findIndex((item) => item?.isPrimary); if (primaryIndex >= 0) await tx.productImage.updateMany({ where: { productId }, data: { isPrimary: false } }); await tx.productImage.createMany({ data: uploaded.map((item, index) => ({ productId, url: item.secure_url, publicId: item.public_id, sortOrder: (max._max.sortOrder ?? -1) + index + 1, isPrimary: primaryIndex >= 0 ? index === primaryIndex : existingPrimary === 0 && index === 0 })) }); return tx.productImage.findMany({ where: { productId }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }); }); } catch (error) { await Promise.allSettled(uploaded.map((item) => destroyProductImage(item.public_id))); throw error; } }
export async function reorderImages(productId, imageIds) { const images = await prisma.productImage.findMany({ where: { productId }, select: { id: true } }); if (!Array.isArray(imageIds) || imageIds.length !== images.length || new Set(imageIds).size !== images.length || imageIds.some((id) => !images.some((image) => image.id === id))) throw new AppError('imageIds must contain every image of this product exactly once.', 400, { code: 'VALIDATION_ERROR' }); await prisma.$transaction(imageIds.map((id, sortOrder) => prisma.productImage.update({ where: { id }, data: { sortOrder } }))); return prisma.productImage.findMany({ where: { productId }, orderBy: { sortOrder: 'asc' } }); }
export async function setPrimaryImage(productId, imageId) { const image = await prisma.productImage.findFirst({ where: { id: imageId, productId } }); if (!image) throw imageNotFound(); return prisma.$transaction(async (tx) => { await tx.productImage.updateMany({ where: { productId }, data: { isPrimary: false } }); return tx.productImage.update({ where: { id: imageId }, data: { isPrimary: true } }); }); }
export async function deleteImage(productId, imageId) { const image = await prisma.productImage.findFirst({ where: { id: imageId, productId } }); if (!image) throw imageNotFound(); await prisma.productImage.delete({ where: { id: image.id } }); try { await destroyProductImage(image.publicId); } catch (error) { await prisma.productImage.create({ data: image }); throw new AppError('Cloudinary deletion failed; the image was restored and may be retried.', 502, { code: 'CLOUDINARY_DELETE_FAILED' }); } }
