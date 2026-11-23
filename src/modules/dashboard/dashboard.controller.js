import { asyncHandler } from '../../utils/asyncHandler.js';
import * as dashboard from './dashboard.service.js';
import { validateComparisonQuery, validateDashboardQuery } from './dashboard.validation.js';

export const statistics = asyncHandler(async (req, res) => {
  const result = await dashboard.getDashboardStatistics(validateDashboardQuery(req.query));
  res.status(200).json({ success: true, data: result });
});

export const salesComparison = asyncHandler(async (req, res) => {
  const result = await dashboard.getSalesComparison(validateComparisonQuery(req.query));
  res.status(200).json({ success: true, data: result });
});
