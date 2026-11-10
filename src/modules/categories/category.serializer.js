export function toPublicCategory(category) {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    imageUrl: category.imageUrl,
  };
}

export function toAdminCategory(category) {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    imageUrl: category.imageUrl,
    imagePublicId: category.imagePublicId,
    isActive: category.isActive,
    sortOrder: category.sortOrder,
    // Total associated products, including soft-deleted ones (they also block deletion).
    productCount: category._count?.products ?? 0,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}