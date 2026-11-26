import { prisma } from '../../config/prisma.js';
import { destroyProductImage, uploadSiteImage } from '../../config/cloudinary.js';
import { AppError } from '../../utils/AppError.js';

const invalid = () => new AppError('Images must be JPEG, PNG, or WebP data URIs.', 400, { code: 'VALIDATION_ERROR' });
const notFound = () => new AppError('Site asset not found.', 404, { code: 'SITE_ASSET_NOT_FOUND' });

function dataUri(value) {
  if (typeof value !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(value)) throw invalid();
  if (Buffer.byteLength(value.slice(value.indexOf(',') + 1), 'base64') > 5 * 1024 * 1024) {
    throw new AppError('Each image must be at most 5 MB.', 400, { code: 'VALIDATION_ERROR' });
  }
  return value;
}

export const list = () => prisma.siteAsset.findMany({ orderBy: { createdAt: 'desc' } });
export async function upload({ data, sectionKey }) {
  const uploaded = await uploadSiteImage(dataUri(data));
  try {
    return await prisma.siteAsset.create({ data: { url: uploaded.secure_url, publicId: uploaded.public_id, sectionKey: sectionKey ?? null } });
  } catch (error) {
    await destroyProductImage(uploaded.public_id).catch(() => undefined);
    throw error;
  }
}
export async function remove(id) {
  const asset = await prisma.siteAsset.findUnique({ where: { id } });
  if (!asset) throw notFound();
  const content = await prisma.siteContent.findMany({ select: { key: true, value: true } });
  const owner = content.find((item) => JSON.stringify(item.value).includes(asset.publicId));
  if (owner) {
    throw new AppError(`This image is still used by the "${owner.key}" content item. Replace or remove that reference first.`, 409, { code: 'SITE_ASSET_IN_USE' });
  }
  await prisma.siteAsset.delete({ where: { id } });
  try { await destroyProductImage(asset.publicId); }
  catch (error) { await prisma.siteAsset.create({ data: asset }); throw new AppError('Cloudinary deletion failed; the asset was restored and may be retried.', 502, { code: 'CLOUDINARY_DELETE_FAILED' }); }
}
