import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';

const notFound = () => new AppError('Contact message not found.', 404, { code: 'CONTACT_MESSAGE_NOT_FOUND' });
export const create = (data) => prisma.contactMessage.create({ data });
export const list = () => prisma.contactMessage.findMany({ orderBy: { createdAt: 'desc' } });
export async function markRead(id) {
  const result = await prisma.contactMessage.updateMany({ where: { id, readAt: null }, data: { readAt: new Date() } });
  if (!result.count) {
    const existing = await prisma.contactMessage.findUnique({ where: { id } });
    if (!existing) throw notFound();
    return existing;
  }
  return prisma.contactMessage.findUnique({ where: { id } });
}
