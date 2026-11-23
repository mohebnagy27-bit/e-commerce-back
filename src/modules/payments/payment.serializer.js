import { formatMoney } from '../../utils/money.js';

function base(payment) {
  return {
    method: payment.method,
    status: payment.status,
    amount: formatMoney(payment.amount),
    currency: payment.currency,
    paidAt: payment.paidAt,
  };
}

// Customers receive only the payment information needed to track their own order.
export function toCustomerPayment(payment) {
  return base(payment);
}

// Admins need the audit fields for manual collection/transfer verification.
export function toAdminPayment(payment) {
  return {
    id: payment.id,
    orderId: payment.orderId,
    ...base(payment),
    confirmedById: payment.confirmedById,
    adminNote: payment.adminNote,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}
