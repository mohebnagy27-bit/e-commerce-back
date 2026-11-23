import { asyncHandler } from '../../utils/asyncHandler.js';
import { validateIdParam } from '../../utils/validation.js';
import { toAdminPayment, toCustomerPayment } from './payment.serializer.js';
import * as payments from './payment.service.js';
import { validateConfirmationBody } from './payment.validation.js';

export const getMine = asyncHandler(async (req, res) => {
  const payment = await payments.getCustomerPayment(req.user.id, validateIdParam(req.params.orderId, 'orderId'));
  res.status(200).json({ success: true, data: { payment: toCustomerPayment(payment) } });
});

export const getAdmin = asyncHandler(async (req, res) => {
  const payment = await payments.getAdminPayment(validateIdParam(req.params.orderId, 'orderId'));
  res.status(200).json({ success: true, data: { payment: toAdminPayment(payment) } });
});

export const confirm = asyncHandler(async (req, res) => {
  const orderId = validateIdParam(req.params.orderId, 'orderId');
  const { adminNote } = validateConfirmationBody(req.body);
  const payment = await payments.confirmPayment(orderId, req.user.id, adminNote);
  res.status(200).json({ success: true, message: 'Payment confirmed as paid.', data: { payment: toAdminPayment(payment) } });
});
