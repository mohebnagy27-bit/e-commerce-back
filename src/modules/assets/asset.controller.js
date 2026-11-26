import { asyncHandler } from '../../utils/asyncHandler.js';
import { validateIdParam } from '../../utils/validation.js';
import * as assets from './asset.service.js';

const serialize = (asset) => ({ id: asset.id, sectionKey: asset.sectionKey, url: asset.url, publicId: asset.publicId, createdAt: asset.createdAt });
export const list = asyncHandler(async (_req, res) => res.status(200).json({ success: true, data: { assets: (await assets.list()).map(serialize) } }));
export const upload = asyncHandler(async (req, res) => {
  const sectionKey = typeof req.body?.sectionKey === 'string' && /^[a-z][a-z0-9-]{0,79}$/.test(req.body.sectionKey) ? req.body.sectionKey : undefined;
  if (req.body?.sectionKey !== undefined && !sectionKey) return res.status(400).json({ success: false, message: 'Validation failed.', code: 'VALIDATION_ERROR' });
  res.status(201).json({ success: true, data: { asset: serialize(await assets.upload({ data: req.body?.data, sectionKey })) } });
});
export const remove = asyncHandler(async (req, res) => { await assets.remove(validateIdParam(req.params.assetId, 'assetId')); res.status(200).json({ success: true, message: 'Site asset deleted.' }); });
