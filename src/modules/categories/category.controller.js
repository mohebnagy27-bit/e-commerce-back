import { asyncHandler } from '../../utils/asyncHandler.js';
import { validateIdParam } from '../../utils/validation.js';
import * as categoryService from './category.service.js';
import { toAdminCategory, toPublicCategory } from './category.serializer.js';
import {
  validateCategoryListQuery,
  validateCreateCategoryBody,
  validateStatusBody,
  validateUpdateCategoryBody,
} from './category.validation.js';

// ---------- Public ----------

export const listPublicCategories = asyncHandler(async (req, res) => {
  const categories = await categoryService.listPublicCategories();
  res.status(200).json({ success: true, data: { categories: categories.map(toPublicCategory) } });
});

export const getPublicCategory = asyncHandler(async (req, res) => {
  const category = await categoryService.getPublicCategory(validateIdParam(req.params.id));
  res.status(200).json({ success: true, data: { category: toPublicCategory(category) } });
});

// ---------- Admin ----------

export const listAdminCategories = asyncHandler(async (req, res) => {
  const filter = validateCategoryListQuery(req.query);
  const categories = await categoryService.listAdminCategories(filter);
  res.status(200).json({ success: true, data: { categories: categories.map(toAdminCategory) } });
});

export const getAdminCategory = asyncHandler(async (req, res) => {
  const category = await categoryService.getAdminCategory(validateIdParam(req.params.id));
  res.status(200).json({ success: true, data: { category: toAdminCategory(category) } });
});

export const createCategory = asyncHandler(async (req, res) => {
  const input = validateCreateCategoryBody(req.body);
  const category = await categoryService.createCategory(input, req.body?.imageData);
  res.status(201).json({
    success: true,
    message: 'Category created successfully.',
    data: { category: toAdminCategory(category) },
  });
});

export const updateCategory = asyncHandler(async (req, res) => {
  const id = validateIdParam(req.params.id);
  const changes = validateUpdateCategoryBody(req.body);
  const category = await categoryService.updateCategory(id, changes);
  res.status(200).json({
    success: true,
    message: 'Category updated successfully.',
    data: { category: toAdminCategory(category) },
  });
});

export const uploadCategoryImage = asyncHandler(async (req, res) => {
  const category = await categoryService.replaceCategoryImage(
    validateIdParam(req.params.id),
    req.body?.data,
  );
  res.status(200).json({
    success: true,
    message: 'Category image updated successfully.',
    data: { category: toAdminCategory(category) },
  });
});

export const removeCategoryImage = asyncHandler(async (req, res) => {
  const category = await categoryService.removeCategoryImage(validateIdParam(req.params.id));
  res.status(200).json({
    success: true,
    message: 'Category image removed successfully.',
    data: { category: toAdminCategory(category) },
  });
});

export const setCategoryStatus = asyncHandler(async (req, res) => {
  const id = validateIdParam(req.params.id);
  const { isActive } = validateStatusBody(req.body);
  const category = await categoryService.updateCategory(id, { isActive });
  res.status(200).json({
    success: true,
    message: isActive ? 'Category activated.' : 'Category deactivated.',
    data: { category: toAdminCategory(category) },
  });
});

export const deleteCategory = asyncHandler(async (req, res) => {
  await categoryService.deleteCategory(validateIdParam(req.params.id));
  res.status(200).json({ success: true, message: 'Category deleted successfully.' });
});
