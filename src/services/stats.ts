import type { PipelineStage } from 'mongoose';
import { Order } from '../models/Orders.js';

interface Facets {
  byStatus: { _id: string; count: number }[];
  revenue: { _id: null; total: number }[];
  daily: { _id: string; total: number }[];
}

const DAYS = 14;
const TIMEZONE = 'Asia/Dhaka';

/** Order counts, paid revenue and a 14-day revenue series for the given orders. */
export async function orderStats(match: PipelineStage.Match['$match']) {
  const paid = {
    $match: { paymentStatus: 'Paid', status: { $ne: 'Cancelled' } },
  } as const;
  const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000);

  const [result] = await Order.aggregate<Facets>([
    { $match: match },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        revenue: [paid, { $group: { _id: null, total: { $sum: '$total' } } }],
        daily: [
          paid,
          { $match: { createdAt: { $gte: since } } },
          {
            $group: {
              _id: {
                $dateToString: {
                  format: '%m-%d',
                  date: '$createdAt',
                  timezone: TIMEZONE,
                },
              },
              total: { $sum: '$total' },
            },
          },
          { $sort: { _id: 1 } },
        ],
      },
    },
  ]);

  const count = (status: string) =>
    result.byStatus.find((s) => s._id === status)?.count ?? 0;
  const totalOrders = result.byStatus.reduce((sum, s) => sum + s.count, 0);

  return {
    totalOrders,
    pendingOrders: count('Pending'),
    deliveredOrders: count('Delivered'),
    revenue: result.revenue[0]?.total ?? 0,
    ordersByStatus: result.byStatus.map((s) => ({
      label: s._id,
      value: s.count,
    })),
    dailyRevenue: result.daily.map((d) => ({ label: d._id, value: d.total })),
  };
}
