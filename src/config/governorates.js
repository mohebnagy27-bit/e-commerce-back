/**
 * Trusted list of Egypt's 27 governorates.
 *
 * Used ONLY for validation (and to feed the admin dropdown later).
 * It is never inserted into the database by the seed and contains no prices.
 *
 * When an admin creates a ShippingRate, the admin selects a governorate by `code`.
 * The API then reads governorateEn and governorateAr from this list, so the admin
 * never types the names and the English/Arabic pair is always consistent.
 */

const GOVERNORATES = [
  ['cairo', 'Cairo', 'القاهرة'],
  ['giza', 'Giza', 'الجيزة'],
  ['alexandria', 'Alexandria', 'الإسكندرية'],
  ['qalyubia', 'Qalyubia', 'القليوبية'],
  ['port-said', 'Port Said', 'بورسعيد'],
  ['suez', 'Suez', 'السويس'],
  ['damietta', 'Damietta', 'دمياط'],
  ['dakahlia', 'Dakahlia', 'الدقهلية'],
  ['sharqia', 'Sharqia', 'الشرقية'],
  ['gharbia', 'Gharbia', 'الغربية'],
  ['monufia', 'Monufia', 'المنوفية'],
  ['kafr-el-sheikh', 'Kafr El Sheikh', 'كفر الشيخ'],
  ['beheira', 'Beheira', 'البحيرة'],
  ['ismailia', 'Ismailia', 'الإسماعيلية'],
  ['faiyum', 'Faiyum', 'الفيوم'],
  ['beni-suef', 'Beni Suef', 'بني سويف'],
  ['minya', 'Minya', 'المنيا'],
  ['asyut', 'Asyut', 'أسيوط'],
  ['sohag', 'Sohag', 'سوهاج'],
  ['qena', 'Qena', 'قنا'],
  ['luxor', 'Luxor', 'الأقصر'],
  ['aswan', 'Aswan', 'أسوان'],
  ['red-sea', 'Red Sea', 'البحر الأحمر'],
  ['new-valley', 'New Valley', 'الوادي الجديد'],
  ['matrouh', 'Matrouh', 'مطروح'],
  ['north-sinai', 'North Sinai', 'شمال سيناء'],
  ['south-sinai', 'South Sinai', 'جنوب سيناء'],
];

export const EGYPT_GOVERNORATES = Object.freeze(
  GOVERNORATES.map(([code, nameEn, nameAr]) => Object.freeze({ code, nameEn, nameAr }))
);

export function findGovernorateByCode(code) {
  if (typeof code !== 'string') return undefined;
  return EGYPT_GOVERNORATES.find((governorate) => governorate.code === code.trim());
}

export function findGovernorateByNameEn(nameEn) {
  if (typeof nameEn !== 'string') return undefined;
  const normalized = nameEn.trim().toLowerCase();
  return EGYPT_GOVERNORATES.find((governorate) => governorate.nameEn.toLowerCase() === normalized);
}