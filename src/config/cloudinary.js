import { v2 as cloudinary } from 'cloudinary';
import { AppError } from '../utils/AppError.js';

function configured() {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}
function client() {
  if (!configured()) throw new AppError('Cloudinary is not configured.', 503, { code: 'CLOUDINARY_NOT_CONFIGURED' });
  cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
  return cloudinary;
}
export async function uploadProductImage(data) { return client().uploader.upload(data, { folder: 'paulas-ecommerce/products', resource_type: 'image' }); }
export async function destroyProductImage(publicId) { return client().uploader.destroy(publicId, { resource_type: 'image', invalidate: true }); }
export async function uploadSiteImage(data) { return client().uploader.upload(data, { folder: 'paulas-ecommerce/site', resource_type: 'image' }); }
export async function uploadCategoryImage(data) { return client().uploader.upload(data, { folder: 'paulas-ecommerce/categories', resource_type: 'image' }); }
