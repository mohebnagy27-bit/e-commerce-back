import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { addressConflict } from './address.validation.js';

const MAX_TRANSACTION_ATTEMPTS = 3;

function toData(address) {
  return {
    fullName: address.fullName,
    phone: address.phone,
    governorate: address.governorate.nameEn,
    city: address.city,
    area: address.area,
    street: address.street,
    buildingNumber: address.buildingNumber,
    apartmentNumber: address.apartmentNumber,
    deliveryInstructions: address.deliveryInstructions,
    isDefault: true,
  };
}

// The initial migration's partial unique index permits exactly one current
// address per user without deleting any legacy non-default address records.
export async function saveDefaultAddress(db, userId, address) {
  const existing = await db.address.findFirst({ where: { userId, isDefault: true } });
  if (existing) return db.address.update({ where: { id: existing.id }, data: toData(address) });
  return db.address.create({ data: { userId, ...toData(address) } });
}

export function getSavedAddress(userId) {
  return prisma.address.findFirst({ where: { userId, isDefault: true } });
}

export async function updateSavedAddress(userId, address) {
  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(
        (tx) => saveDefaultAddress(tx, userId, address),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (error) {
      if (error?.code !== 'P2034' && error?.code !== 'P2002') throw error;
    }
  }
  throw addressConflict();
}
