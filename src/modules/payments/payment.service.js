import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/AppError.js';
import { paymentNotFound } from './payment.validation.js';

const MAX_TRANSACTION_ATTEMPTS = 3;
const MANUALLY_CONFIRMABLE_METHODS = new Set(['CASH_ON_DELIVERY', 'INSTAPAY']);
const CLOSED_ORDER_STATUSES = new Set(['CANCELLED', 'RETURNED']);
const paymentConflict = (message, code = 'PAYMENT_CONFLICT') => new AppError(message, 409, { code });
const orderNotFound = () => new AppError('Order not found.', 404, { code: 'ORDER_NOT_FOUND' });

async function findPaymentForOrder(db, orderId) {
  return db.payment.findFirst({ where: { orderId }, orderBy: { createdAt: 'asc' } });
}

export async function getCustomerPayment(userId, orderId) {
  const order = await prisma.order.findFirst({ where: { id: orderId, userId }, select: { id: true } });
  if (!order) throw orderNotFound();
  const payment = await findPaymentForOrder(prisma, orderId);
  if (!payment) throw paymentNotFound();
  return payment;
}

export async function getAdminPayment(orderId) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
  if (!order) throw orderNotFound();
  const payment = await findPaymentForOrder(prisma, orderId);
  if (!payment) throw paymentNotFound();
  return payment;
}

export async function confirmPayment(orderId, adminId, adminNote) {
  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, paymentStatus: true } });
        if (!order) throw orderNotFound();
        if (CLOSED_ORDER_STATUSES.has(order.status)) {
          throw paymentConflict('Payments cannot be confirmed for cancelled or returned orders.', 'PAYMENT_NOT_CONFIRMABLE');
        }
        const payment = await findPaymentForOrder(tx, orderId);
        if (!payment) throw paymentNotFound();
        if (!MANUALLY_CONFIRMABLE_METHODS.has(payment.method)) {
          throw paymentConflict('Visa payments cannot be manually confirmed before gateway integration.', 'PAYMENT_METHOD_NOT_MANUALLY_CONFIRMABLE');
        }
        if (payment.status !== 'PENDING') {
          throw paymentConflict('This payment is no longer pending.', 'PAYMENT_ALREADY_PROCESSED');
        }

        const paidAt = new Date();
        const paymentUpdate = await tx.payment.updateMany({
          where: { id: payment.id, status: 'PENDING' },
          data: { status: 'PAID', paidAt, confirmedById: adminId, adminNote },
        });
        if (paymentUpdate.count !== 1) throw paymentConflict('Payment changed concurrently. Reload and try again.', 'PAYMENT_CONFLICT');

        // The conditional update makes the order summary part of the same
        // compare-and-set operation. Any failure rolls back the Payment update.
        const orderUpdate = await tx.order.updateMany({
          where: { id: orderId, paymentStatus: 'PENDING', status: { notIn: ['CANCELLED', 'RETURNED'] } },
          data: { paymentStatus: 'PAID' },
        });
        if (orderUpdate.count !== 1) throw paymentConflict('Order payment state changed concurrently. Reload and try again.', 'PAYMENT_CONFLICT');
        return tx.payment.findUnique({ where: { id: payment.id } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error?.code !== 'P2034') throw error;
    }
  }
  throw paymentConflict('Payment confirmation conflicted with another request. Please retry.', 'PAYMENT_CONFLICT');
}
