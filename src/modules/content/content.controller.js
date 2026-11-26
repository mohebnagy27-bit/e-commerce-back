import { asyncHandler } from '../../utils/asyncHandler.js';
import * as content from './content.service.js';
import { validateContentKey, validateCreateContent, validateUpdateContent } from './content.validation.js';

const serialize = (item) => ({ key: item.key, value: item.value, isActive: item.isActive, sortOrder: item.sortOrder, createdAt: item.createdAt, updatedAt: item.updatedAt });
export const listPublic = asyncHandler(async (_req, res) => res.status(200).json({ success: true, data: { content: (await content.listPublic()).map(serialize) } }));
export const listAdmin = asyncHandler(async (_req, res) => res.status(200).json({ success: true, data: { content: (await content.listAdmin()).map(serialize) } }));
export const getAdmin = asyncHandler(async (req, res) => res.status(200).json({ success: true, data: { content: serialize(await content.getAdmin(validateContentKey(req.params.key))) } }));
export const create = asyncHandler(async (req, res) => res.status(201).json({ success: true, data: { content: serialize(await content.create(validateCreateContent(req.body))) } }));
export const update = asyncHandler(async (req, res) => res.status(200).json({ success: true, data: { content: serialize(await content.update(validateContentKey(req.params.key), validateUpdateContent(req.body))) } }));
export const remove = asyncHandler(async (req, res) => { await content.remove(validateContentKey(req.params.key)); res.status(200).json({ success: true, message: 'Content item deleted.' }); });
