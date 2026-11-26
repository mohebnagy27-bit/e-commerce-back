import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';

const notFound = () => new AppError('Content item not found.', 404, { code: 'CONTENT_NOT_FOUND' });

export const listPublic = () => prisma.siteContent.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }] });
export const listAdmin = () => prisma.siteContent.findMany({ orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }] });
export async function getAdmin(key) { const item = await prisma.siteContent.findUnique({ where: { key } }); if (!item) throw notFound(); return item; }
export async function create(data) {
  try { return await prisma.siteContent.create({ data }); }
  catch (error) { if (error?.code === 'P2002') throw new AppError('A content item with this key already exists.', 409, { code: 'CONTENT_KEY_TAKEN' }); throw error; }
}
export async function update(key, data) { await getAdmin(key); return prisma.siteContent.update({ where: { key }, data }); }
export async function remove(key) { await getAdmin(key); await prisma.siteContent.delete({ where: { key } }); }
