import { PrismaClient } from '@prisma/client';

const testDatasourceUrl = process.env.NODE_ENV === 'test' ? process.env.TEST_DATABASE_URL : undefined;
if (process.env.NODE_ENV === 'test' && !testDatasourceUrl) {
  throw new Error('TEST_DATABASE_URL must be set before creating PrismaClient for tests.');
}

export const prisma = new PrismaClient(
  testDatasourceUrl ? { datasources: { db: { url: testDatasourceUrl } } } : undefined
);
