import { EGYPT_GOVERNORATES } from '../../config/governorates.js';
import { formatMoney } from '../../utils/money.js';

const codeByNameEn = new Map(EGYPT_GOVERNORATES.map((governorate) => [governorate.nameEn, governorate.code]));

export function toPublicShippingRate(rate) {
  return {
    code: codeByNameEn.get(rate.governorateEn) ?? null,
    governorateEn: rate.governorateEn,
    governorateAr: rate.governorateAr,
    cost: formatMoney(rate.cost),
  };
}

export function toAdminShippingRate(rate) {
  return {
    id: rate.id,
    ...toPublicShippingRate(rate),
    isActive: rate.isActive,
    createdAt: rate.createdAt,
    updatedAt: rate.updatedAt,
  };
}