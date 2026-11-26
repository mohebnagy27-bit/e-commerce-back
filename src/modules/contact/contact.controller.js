import { asyncHandler } from '../../utils/asyncHandler.js';
import * as contact from './contact.service.js';
import { validateCreateContactMessage, validateMessageId } from './contact.validation.js';

const serialize = (item) => ({ id: item.id, name: item.name, email: item.email, subject: item.subject, message: item.message, readAt: item.readAt, createdAt: item.createdAt });
export const create = asyncHandler(async (req, res) => res.status(201).json({ success: true, message: 'Your message has been sent.', data: { contactMessage: serialize(await contact.create(validateCreateContactMessage(req.body))) } }));
export const list = asyncHandler(async (_req, res) => res.status(200).json({ success: true, data: { contactMessages: (await contact.list()).map(serialize) } }));
export const markRead = asyncHandler(async (req, res) => res.status(200).json({ success: true, data: { contactMessage: serialize(await contact.markRead(validateMessageId(req.params.messageId))) } }));
