import { EGYPT_GOVERNORATES, findGovernorateByCode } from '../../config/governorates.js';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';

const notFound = () =>
  new AppError('Shipping rate not found.', 404, { code: 'SHIPPING_RATE_NOT_FOUND' });

const canonicalOrder = new Map(EGYPT_GOVERNORATES.map((governorate, index) => [governorate.nameEn, index]));

function sortCanonically(rates) {
  return [...rates].sort(
    (a, b) => (canonicalOrder.get(a.governorateEn) ?? 999) - (canonicalOrder.get(b.governorateEn) ?? 999)
  );
}

// ---------- Public ----------

export async function listPublicShippingRates() {
  const rates = await prisma.shippingRate.findMany({ where: { isActive: true } });
  return sortCanonically(rates);
}

export async function getPublicShippingRate(code) {
  const governorate = findGovernorateByCode(code);
  if (!governorate) throw notFound();

  const rate = await prisma.shippingRate.findFirst({
    where: { governorateEn: governorate.nameEn, isActive: true },
  });
  if (!rate) throw notFound();
  return rate;
}

// ---------- Admin ----------

export async function listAdminShippingRates() {
  return sortCanonically(await prisma.shippingRate.findMany());
}

export async function getAdminShippingRate(id) {
  const rate = await prisma.shippingRate.findUnique({ where: { id } });
  if (!rate) throw notFound();
  return rate;
}

// Feeds the admin dropdown: all 27 governorates and whether a rate is already configured.
export async function listGovernorateOptions() {
  const rates = await prisma.shippingRate.findMany({
    select: { id: true, governorateEn: true, isActive: true },
  });
  const byName = new Map(rates.map((rate) => [rate.governorateEn, rate]));

  return EGYPT_GOVERNORATES.map((governorate) => {
    const rate = byName.get(governorate.nameEn);
    return {
      code: governorate.code,
      nameEn: governorate.nameEn,
      nameAr: governorate.nameAr,
      configured: Boolean(rate),
      shippingRateId: rate?.id ?? null,
      isActive: rate?.isActive ?? null,
    };
  });
}

export async function createShippingRate({ governorate, cost, isActive }) {
  try {
    return await prisma.shippingRate.create({
      data: {
        governorateEn: governorate.nameEn,
        governorateAr: governorate.nameAr,
        cost,
        isActive,
      },
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      throw new AppError(
        'A shipping rate for this governorate already exists. Update the existing rate instead.',
        409,
        { code: 'SHIPPING_RATE_ALREADY_EXISTS' }
      );
    }
    throw error;
  }
}

export async function updateShippingRate(id, changes) {
  const existing = await prisma.shippingRate.findUnique({ where: { id } });
  if (!existing) throw notFound();

  if (changes.governorate && changes.governorate.nameEn !== existing.governorateEn) {
    throw new AppError(
      'The governorate of an existing shipping rate cannot be changed. Create a separate rate instead.',
      400,
      { code: 'GOVERNORATE_IMMUTABLE' }
    );
  }

  const data = {};
  if (changes.cost !== undefined) data.cost = changes.cost;
  if (changes.isActive !== undefined) data.isActive = changes.isActive;

  try {
    // The same record is updated in place. No duplicate is ever created.
    return await prisma.shippingRate.update({ where: { id }, data });
  } catch (error) {
    if (error?.code === 'P2025') throw notFound();
    throw error;
  }
}

// Safe to delete: orders keep their own snapshot of the shipping cost and reference no rate row.
export async function deleteShippingRate(id) {
  try {
    await prisma.shippingRate.delete({ where: { id } });
  } catch (error) {
    if (error?.code === 'P2025') throw notFound();
    throw error;
  }
}