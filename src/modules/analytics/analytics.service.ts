import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections } from "../../db/collections.js";
import { idString } from "../../lib/ids.js";

const TZ = "Asia/Dhaka";

function monthStart(monthsAgo: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 1));
}

function fillMonths<T extends { month: string }>(rows: T[], months: number, make: (month: string) => T): T[] {
  const out: T[] = [];
  const now = new Date();
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  for (const key of keys) out.push(byMonth.get(key) ?? make(key));
  return out;
}

interface MonthCount {
  month: string;
  count: number;
}

interface MonthRevenue {
  month: string;
  revenue: number;
}

export async function adminAnalytics() {
  const db = await getDb();
  const cats = collections(db);
  const since = monthStart(5);

  const [totals, listingStatus, monthlyOrders, monthlyListings, monthlyRevenue, popularRaw, appCounts, approvalTrend] =
    await Promise.all([
      cats.users
        .aggregate<{ totalUsers: number; totalSellers: number; pendingSellers: number }>([
          {
            $facet: {
              all: [{ $count: "n" }],
              sellers: [
                { $match: { role: "seller", sellerStatus: { $in: ["pending", "approved"] } } },
                { $count: "n" },
              ],
              pending: [{ $match: { sellerStatus: "pending" } }, { $count: "n" }],
            },
          },
          {
            $project: {
              totalUsers: { $ifNull: [{ $first: "$all.n" }, 0] },
              totalSellers: { $ifNull: [{ $first: "$sellers.n" }, 0] },
              pendingSellers: { $ifNull: [{ $first: "$pending.n" }, 0] },
            },
          },
        ])
        .toArray(),
      cats.listings
        .aggregate<{ _id: string; count: number }>([
          { $match: { deletedAt: null } },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ])
        .toArray(),
      cats.orders
        .aggregate<MonthCount & { _id: Date }>([
          { $match: { createdAt: { $gte: since } } },
          {
            $group: {
              _id: { $dateTrunc: { date: "$createdAt", unit: "month", timezone: TZ } },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      cats.listings
        .aggregate<MonthCount & { _id: Date }>([
          { $match: { createdAt: { $gte: since }, deletedAt: null } },
          {
            $group: {
              _id: { $dateTrunc: { date: "$createdAt", unit: "month", timezone: TZ } },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      cats.payments
        .aggregate<MonthRevenue & { _id: Date }>([
          { $match: { status: "paid", createdAt: { $gte: since } } },
          {
            $group: {
              _id: { $dateTrunc: { date: "$createdAt", unit: "month", timezone: TZ } },
              revenue: { $sum: "$amount" },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      cats.listings
        .aggregate<{ _id: string; count: number }>([
          { $match: { status: { $in: ["approved", "active"] }, deletedAt: null } },
          { $group: { _id: "$categoryId", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 6 },
          {
            $lookup: {
              from: "categories",
              let: { catId: "$_id" },
              pipeline: [
                { $match: { $expr: { $eq: [{ $toString: "$_id" }, "$$catId"] } } },
                { $project: { name: 1, slug: 1, image: 1 } },
              ],
              as: "category",
            },
          },
          { $addFields: { category: { $first: "$category" } } },
          { $project: { _id: 0, categoryId: "$_id", count: 1, name: "$category.name", slug: "$category.slug", image: "$category.image" } },
        ])
        .toArray(),
      cats.sellerApplications
        .aggregate<{ _id: string; count: number }>([{ $group: { _id: "$status", count: { $sum: 1 } } }])
        .toArray(),
      cats.sellerApplications
        .aggregate<{ _id: Date; status: string; count: number }>([
          { $match: { reviewedAt: { $exists: true, $ne: null } } },
          {
            $group: {
              _id: { $dateTrunc: { date: "$reviewedAt", unit: "month", timezone: TZ } },
              status: { $first: "$status" },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
    ]);

  const [revenueRow, orderCount] = await Promise.all([
    cats.payments
      .aggregate<{ total: number }>([{ $match: { status: "paid" } }, { $group: { _id: null, total: { $sum: "$amount" } } }])
      .toArray(),
    cats.orders.countDocuments({}),
  ]);

  const toMonth = (rows: { _id: Date; count: number }[]): MonthCount[] =>
    rows.map((r) => ({ month: new Date(r._id).toISOString().slice(0, 7), count: r.count }));

  const listingByStatus: Record<string, number> = {};
  for (const r of listingStatus) listingByStatus[r._id] = r.count;

  const appByStatus: Record<string, number> = {};
  for (const r of appCounts) appByStatus[r._id] = r.count;

  return {
    totalUsers: totals[0]?.totalUsers ?? 0,
    totalSellers: totals[0]?.totalSellers ?? 0,
    pendingSellers: totals[0]?.pendingSellers ?? 0,
    totalListings: listingStatus.reduce((s, r) => s + r.count, 0),
    listingsByStatus: listingByStatus,
    totalOrders: orderCount,
    totalRevenue: revenueRow[0]?.total ?? 0,
    monthlyOrders: fillMonths(toMonth(monthlyOrders), 6, (month) => ({ month, count: 0 })),
    monthlyListings: fillMonths(toMonth(monthlyListings), 6, (month) => ({ month, count: 0 })),
    monthlyRevenue: fillMonths(
      monthlyRevenue.map((r) => ({ month: new Date(r._id).toISOString().slice(0, 7), revenue: r.revenue })),
      6,
      (month) => ({ month, revenue: 0 }),
    ),
    popularCategories: popularRaw,
    applicationsByStatus: appByStatus,
    approvalTrend: approvalTrend.map((r) => ({
      month: new Date(r._id).toISOString().slice(0, 7),
      status: r.status,
      count: r.count,
    })),
  };
}

export async function sellerAnalytics(sellerId: string) {
  const db = await getDb();
  const cats = collections(db);
  const since = monthStart(5);
  const [listingStatus, orderCount, revenueRow, pendingShipments, monthlyRevenue, recentOrders, trust] = await Promise.all([
    cats.listings
      .aggregate<{ _id: string; count: number }>([
        { $match: { sellerId, deletedAt: null } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
    cats.orders.countDocuments({ sellerId }),
    cats.orders
      .aggregate<{ total: number }>([
        { $match: { sellerId, paymentStatus: "paid" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
    cats.orders.countDocuments({ sellerId, status: "confirmed" }),
    cats.orders
      .aggregate<MonthRevenue & { _id: Date }>([
        { $match: { sellerId, paymentStatus: "paid", createdAt: { $gte: since } } },
        {
          $group: {
            _id: { $dateTrunc: { date: "$createdAt", unit: "month", timezone: TZ } },
            revenue: { $sum: "$amount" },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    cats.orders.find({ sellerId }).sort({ createdAt: -1 }).limit(5).toArray(),
    cats.reviews
      .aggregate<{ avgRating: number | null; reviewCount: number }>([
        { $match: { sellerId } },
        { $group: { _id: null, avgRating: { $avg: "$rating" }, reviewCount: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const byStatus: Record<string, number> = {};
  for (const r of listingStatus) byStatus[r._id] = r.count;

  const recent = await Promise.all(
    recentOrders.map(async (o) => {
      const buyer = await cats.users.findOne({ _id: new ObjectId(o.buyerId) }).catch(() => null);
      return {
        id: idString(o._id),
        title: o.listingSnapshot.title,
        amount: o.amount,
        status: o.status,
        paymentStatus: o.paymentStatus,
        createdAt: o.createdAt.toISOString(),
        buyer: buyer ? { name: buyer.name, email: buyer.email } : null,
      };
    }),
  );

  return {
    totalListings: listingStatus.reduce((s, r) => s + r.count, 0),
    listingsByStatus: byStatus,
    ordersReceived: orderCount,
    salesRevenue: revenueRow[0]?.total ?? 0,
    pendingShipments,
    monthlyRevenue: fillMonths(
      monthlyRevenue.map((r) => ({ month: new Date(r._id).toISOString().slice(0, 7), revenue: r.revenue })),
      6,
      (month) => ({ month, revenue: 0 }),
    ),
    recentOrders: recent,
    trust: { avgRating: trust[0]?.avgRating ?? null, reviewCount: trust[0]?.reviewCount ?? 0 },
  };
}

export async function buyerAnalytics(buyerId: string) {
  const db = await getDb();
  const cats = collections(db);
  const since = monthStart(5);
  const [orderCount, spentRow, monthlySpending, recentOrders, recentReviews, user] = await Promise.all([
    cats.orders.countDocuments({ buyerId }),
    cats.orders
      .aggregate<{ total: number }>([
        { $match: { buyerId, paymentStatus: "paid" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
    cats.orders
      .aggregate<MonthRevenue & { _id: Date }>([
        { $match: { buyerId, paymentStatus: "paid", createdAt: { $gte: since } } },
        {
          $group: {
            _id: { $dateTrunc: { date: "$createdAt", unit: "month", timezone: TZ } },
            revenue: { $sum: "$amount" },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    cats.orders.find({ buyerId }).sort({ createdAt: -1 }).limit(5).toArray(),
    cats.reviews.find({ reviewerId: buyerId }).sort({ createdAt: -1 }).limit(5).toArray(),
    cats.users.findOne({ _id: new ObjectId(buyerId) }),
  ]);

  return {
    totalOrders: orderCount,
    totalSpent: spentRow[0]?.total ?? 0,
    wishlistCount: user?.wishlist.length ?? 0,
    monthlySpending: fillMonths(
      monthlySpending.map((r) => ({ month: r._id.toISOString().slice(0, 7), revenue: r.revenue })),
      6,
      (month) => ({ month, revenue: 0 }),
    ),
    recentOrders: recentOrders.map((o) => ({
      id: idString(o._id),
      title: o.listingSnapshot.title,
      image: o.listingSnapshot.image,
      amount: o.amount,
      status: o.status,
      paymentStatus: o.paymentStatus,
      createdAt: o.createdAt.toISOString(),
    })),
    recentReviews: recentReviews.map((r) => ({
      id: idString(r._id),
      rating: r.rating,
      comment: r.comment,
      listingId: r.listingId,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function publicStats() {
  const db = await getDb();
  const cats = collections(db);
  const [users, sellers, listings, orders] = await Promise.all([
    cats.users.countDocuments({}),
    cats.users.countDocuments({ role: "seller", sellerStatus: "approved" }),
    cats.listings.countDocuments({ status: { $in: ["approved", "active"] }, deletedAt: null }),
    cats.orders.countDocuments({ paymentStatus: "paid" }),
  ]);
  return { totalUsers: users, totalSellers: sellers, totalListings: listings, totalOrders: orders };
}
