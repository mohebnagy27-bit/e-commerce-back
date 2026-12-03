import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { formatMoney } from '../../utils/money.js';

const paidRevenueWhere = (range) => ({
  status: 'PAID',
  paidAt: { gte: range.from, lt: range.endExclusive },
  // PAID is not enough: a returned order is no longer retained revenue even
  // while its payment record remains PAID pending an external refund.
  order: { status: { notIn: ['CANCELLED', 'RETURNED'] } },
});

async function revenueFor(range) {
  const [aggregate, paymentCount] = await Promise.all([
    prisma.payment.aggregate({ where: paidRevenueWhere(range), _sum: { amount: true } }),
    prisma.payment.count({ where: paidRevenueWhere(range) }),
  ]);
  return { revenue: formatMoney(aggregate._sum.amount ?? 0), paymentCount };
}

export async function getDashboardStatistics({ from, to, endExclusive, interval }) {
  const range = { from, to, endExclusive };
  const [totalOrders, totalCategories, totalProducts, sales] = await Promise.all([
    prisma.order.count({ where: { createdAt: { gte: from, lt: endExclusive } } }),
    prisma.category.count(),
    prisma.product.count({ where: { deletedAt: null } }),
    revenueFor(range),
  ]);
  // `date_trunc` takes a text literal. `interval` is validation-controlled,
  // and the raw fragments include the required SQL quotes.
  const unit = interval === 'month' ? Prisma.raw("'month'") : Prisma.raw("'day'");
  const points = await prisma.$queryRaw(Prisma.sql`
    SELECT date_trunc(${unit}, p.paid_at) AS bucket,
           COALESCE(SUM(p.amount), 0) AS revenue,
           COUNT(p.id)::int AS "paymentCount"
    FROM payments p
    INNER JOIN orders o ON o.id = p.order_id
    WHERE p.status = 'PAID'
      AND o.status NOT IN ('CANCELLED', 'RETURNED')
      AND p.paid_at >= ${from}
      AND p.paid_at < ${endExclusive}
    GROUP BY 1
    ORDER BY 1
  `);
  return {
    currency: 'EGP',
    range: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), interval },
    summary: { totalOrders, totalCategories, totalProducts, paidRevenue: sales.revenue, paidPaymentCount: sales.paymentCount },
    salesChart: points.map((point) => ({ date: point.bucket.toISOString().slice(0, 10), revenue: formatMoney(point.revenue), paymentCount: Number(point.paymentCount) })),
  };
}

export async function getSalesComparison({ current, comparison }) {
  const [currentResult, comparisonResult] = await Promise.all([revenueFor(current), revenueFor(comparison)]);
  const currentRevenue = new Prisma.Decimal(currentResult.revenue);
  const comparisonRevenue = new Prisma.Decimal(comparisonResult.revenue);
  return {
    currency: 'EGP',
    current: { from: current.from.toISOString().slice(0, 10), to: current.to.toISOString().slice(0, 10), ...currentResult },
    comparison: { from: comparison.from.toISOString().slice(0, 10), to: comparison.to.toISOString().slice(0, 10), ...comparisonResult },
    difference: formatMoney(currentRevenue.minus(comparisonRevenue)),
  };
}
