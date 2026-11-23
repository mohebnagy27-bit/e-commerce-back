import { findGovernorateByNameEn } from '../../config/governorates.js';

export function toSavedAddress(address) {
  if (!address) return null;
  return {
    fullName: address.fullName,
    phone: address.phone,
    governorateCode: findGovernorateByNameEn(address.governorate)?.code ?? null,
    city: address.city,
    area: address.area,
    street: address.street,
    buildingNumber: address.buildingNumber,
    apartmentNumber: address.apartmentNumber,
    deliveryInstructions: address.deliveryInstructions,
    updatedAt: address.updatedAt,
  };
}
