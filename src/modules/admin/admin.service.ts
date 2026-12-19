import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections, type UserDoc } from "../../db/collections.js";
import { conflict, forbidden, notFound } from "../../lib/app-error.js";
import { escapeRegExp, idString, toObjectId } from "../../lib/ids.js";
import { serializeOrder } from "../orders/orders.service.js";
import { createNotification } from "../notifications/notifications.service.js";
import { serializeListing } from "../listings/listings.service.js";

export function serializeUser(doc: UserDoc) {
  return {
    id: idString(doc._id),
    name: doc.name,
    email: doc.email,
    emailVerified: doc.emailVerified,
    image: doc.image ?? null,
    phone: doc.phone ?? null,
    address: doc.address ?? null,
    role: doc.role,
    sellerStatus: doc.sellerStatus,
    businessName: doc.businessName ?? null,
    businessDescription: doc.businessDescription ?? null,
    isBanned: doc.isBanned,
    wishlistCount: doc.wishlist?.length ?? 0,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function listUsers(adminId: string, opts: { q?: string; role?: string; page: number; limit: number }) {
  void adminId;
  const db = await getDb();
  const cats = collections(db);
  const match: Record<string, unknown> = {};
  if (opts.role) match["role"] = opts.role;
  if (opts.q) {
    const rx = { $regex: escapeRegExp(opts.q), $options: "i" };
    match["$or"] = [{ name: rx }, { email: rx }];
  }
  const [docs, total] = await Promise.all([
    cats.users.find(match as never).sort({ createdAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
    cats.users.countDocuments(match as never),
  ]);
  return { items: docs.map(serializeUser), total, page: opts.page, totalPages: Math.max(1, Math.ceil(total / opts.limit)) };
}

export async function getUserDetail(id: string) {
  const db = await getDb();
  const cats = collections(db);
  const user = await cats.users.findOne({ _id: toObjectId(id) });
  if (!user) throw notFound("User not found");
  const orders = await cats.orders.find({ buyerId: id }).sort({ createdAt: -1 }).limit(20).toArray();
  return { user: serializeUser(user), orders: orders.map((o) => serializeOrder(o)) };
}

export async function setBan(admin: UserDoc, targetId: string, banned: boolean) {
  if (idString(admin._id) === targetId) throw forbidden("CANNOT_BAN_SELF", "You cannot ban your own account");
  const db = await getDb();
  const cats = collections(db);
  const target = await cats.users.findOne({ _id: toObjectId(targetId) });
  if (!target) throw notFound("User not found");
  if (target.role === "admin") throw forbidden("CANNOT_BAN_ADMIN", "Admin accounts cannot be banned");
  await cats.users.updateOne({ _id: target._id }, { $set: { isBanned: banned } });
  return { ...serializeUser(target), isBanned: banned };
}

export async function promoteToSeller(admin: UserDoc, targetId: string) {
  const db = await getDb();
  const cats = collections(db);
  const target = await cats.users.findOne({ _id: toObjectId(targetId) });
  if (!target) throw notFound("User not found");
  if (target.role === "admin") throw forbidden("CANNOT_PROMOTE_ADMIN", "Admin accounts cannot be promoted");
  await cats.users.updateOne(
    { _id: target._id },
    { $set: { role: "seller", sellerStatus: "approved", rejectedReason: undefined } },
  );
  // Audit application row (reviewedBy) for the promotion.
  await cats.sellerApplications.insertOne({
    _id: new ObjectId(),
    userId: targetId,
    businessName: target.businessName ?? target.name,
    businessDescription: target.businessDescription ?? "Promoted by admin",
    nidOrDocument: "",
    status: "approved",
    reviewedBy: idString(admin._id),
    reviewedAt: new Date(),
    createdAt: new Date(),
  });
  await createNotification({
    userId: targetId,
    type: "application_approved",
    title: "You are now a seller",
    body: "An admin promoted your account to seller. You can now create listings.",
    link: "/dashboard/seller",
  });
  return { ...serializeUser(target), role: "seller" as const, sellerStatus: "approved" as const };
}

/** Reject a seller account that has no application row (e.g. signup raced the
 * application POST). Records an audit row and notifies the applicant. */
export async function rejectSeller(admin: UserDoc, targetId: string, reason: string) {
  const db = await getDb();
  const cats = collections(db);
  const target = await cats.users.findOne({ _id: toObjectId(targetId) });
  if (!target) throw notFound("User not found");
  if (target.role !== "seller") throw conflict("NOT_SELLER", "This account is not a seller");
  if (target.sellerStatus !== "pending") throw conflict("NOT_PENDING", "Only pending sellers can be rejected");

  await cats.users.updateOne({ _id: target._id }, { $set: { sellerStatus: "rejected", rejectedReason: reason } });
  await cats.sellerApplications.insertOne({
    _id: new ObjectId(),
    userId: targetId,
    businessName: target.businessName ?? target.name,
    businessDescription: target.businessDescription ?? "",
    nidOrDocument: "",
    status: "rejected",
    rejectionReason: reason,
    reviewedBy: idString(admin._id),
    reviewedAt: new Date(),
    createdAt: new Date(),
  });
  await createNotification({
    userId: targetId,
    type: "application_rejected",
    title: "Seller application rejected",
    body: `Reason: ${reason}`,
    link: "/dashboard/user/become-seller",
  });
  return { ...serializeUser(target), sellerStatus: "rejected" as const };
}

export async function listSellers(opts: { sellerStatus?: string; page: number; limit: number }) {
  const db = await getDb();
  const cats = collections(db);
  const match: Record<string, unknown> = { role: "seller" };
  if (opts.sellerStatus) match["sellerStatus"] = opts.sellerStatus;
  const [docs, total] = await Promise.all([
    cats.users.find(match as never).sort({ createdAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
    cats.users.countDocuments(match as never),
  ]);
  return { items: docs.map(serializeUser), total, page: opts.page, totalPages: Math.max(1, Math.ceil(total / opts.limit)) };
}

export async function sellerOverview(id: string) {
  const db = await getDb();
  const cats = collections(db);
  const seller = await cats.users.findOne({ _id: toObjectId(id) });
  if (!seller) throw notFound("Seller not found");
  const [listings, sales] = await Promise.all([
    cats.listings.find({ sellerId: id, deletedAt: null }).sort({ createdAt: -1 }).limit(50).toArray(),
    cats.orders.find({ sellerId: id }).sort({ createdAt: -1 }).limit(20).toArray(),
  ]);
  return {
    seller: serializeUser(seller),
    listings: listings.map((l) => serializeListing(l)),
    sales: sales.map((o) => serializeOrder(o)),
  };
}

export async function listAdminOrders(opts: {
  q?: string;
  status?: string;
  paymentStatus?: string;
  from?: string;
  to?: string;
  refundRequested?: boolean;
  page: number;
  limit: number;
}) {
  const db = await getDb();
  const cats = collections(db);
  const match: Record<string, unknown> = {};
  if (opts.status) match["status"] = opts.status;
  if (opts.paymentStatus) match["paymentStatus"] = opts.paymentStatus;
  if (opts.refundRequested) match["refundRequest"] = { $ne: null };
  if (opts.from || opts.to) {
    match["createdAt"] = {
      ...(opts.from ? { $gte: new Date(opts.from) } : {}),
      ...(opts.to ? { $lte: new Date(new Date(opts.to).setHours(23, 59, 59, 999)) } : {}),
    };
  }
  if (opts.q) {
    const q = opts.q;
    const userMatch = /^[a-fA-F0-9]{24}$/.test(q)
      ? [{ _id: toObjectId(q) }]
      : [{ name: { $regex: escapeRegExp(q), $options: "i" } }, { email: { $regex: escapeRegExp(q), $options: "i" } }];
    const matchedUsers = await cats.users.find({ $or: userMatch } as never).project({ _id: 1 }).toArray();
    const userIds = matchedUsers.map((u) => idString(u._id));
    const or: Record<string, unknown>[] = [{ buyerId: { $in: userIds } }, { sellerId: { $in: userIds } }];
    if (opts.q.length >= 4) or.push({ _id: { $regex: escapeRegExp(opts.q) } } as never);
    match["$or"] = or;
  }
  const [docs, total] = await Promise.all([
    cats.orders.find(match as never).sort({ createdAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
    cats.orders.countDocuments(match as never),
  ]);
  const items = await Promise.all(
    docs.map(async (o) => {
      const [buyer, seller] = await Promise.all([
        cats.users.findOne({ _id: new ObjectId(o.buyerId) }).catch(() => null),
        cats.users.findOne({ _id: new ObjectId(o.sellerId) }).catch(() => null),
      ]);
      return serializeOrder(o, {
        buyer: buyer ? { name: buyer.name, email: buyer.email } : null,
        seller: seller ? { name: seller.name, email: seller.email } : null,
      });
    }),
  );
  return { items, total, page: opts.page, totalPages: Math.max(1, Math.ceil(total / opts.limit)) };
}

export async function listTransactions(opts: { status?: string; method?: string; from?: string; to?: string; page: number; limit: number }) {
  const db = await getDb();
  const cats = collections(db);
  const match: Record<string, unknown> = {};
  if (opts.status) match["status"] = opts.status;
  if (opts.method) match["method"] = opts.method;
  if (opts.from || opts.to) {
    match["createdAt"] = {
      ...(opts.from ? { $gte: new Date(opts.from) } : {}),
      ...(opts.to ? { $lte: new Date(new Date(opts.to).setHours(23, 59, 59, 999)) } : {}),
    };
  }
  const [docs, total, revenueRows] = await Promise.all([
    cats.payments.find(match as never).sort({ createdAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
    cats.payments.countDocuments(match as never),
    cats.payments.aggregate<{ total: number }>([{ $match: { status: "paid" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
  ]);
  const items = await Promise.all(
    docs.map(async (p) => {
      const order = await cats.orders.findOne({ _id: toObjectId(p.orderId) }).catch(() => null);
      const [buyer, seller] = order
        ? await Promise.all([
            cats.users.findOne({ _id: new ObjectId(order.buyerId) }).catch(() => null),
            cats.users.findOne({ _id: new ObjectId(order.sellerId) }).catch(() => null),
          ])
        : [null, null];
      return {
        id: idString(p._id),
        transactionId: p.transactionId,
        orderId: p.orderId,
        amount: p.amount,
        method: p.method,
        status: p.status,
        gatewayResponse: p.gatewayResponse,
        createdAt: p.createdAt.toISOString(),
        buyer: buyer ? { name: buyer.name, email: buyer.email } : null,
        seller: seller ? { name: seller.name, email: seller.email } : null,
        orderStatus: order?.status ?? null,
      };
    }),
  );
  return { items, total, revenue: revenueRows[0]?.total ?? 0, page: opts.page, totalPages: Math.max(1, Math.ceil(total / opts.limit)) };
}

export async function listAdminReviews(opts: { q?: string; page: number; limit: number }) {
  const db = await getDb();
  const cats = collections(db);
  const match: Record<string, unknown> = {};
  if (opts.q) match["comment"] = { $regex: escapeRegExp(opts.q), $options: "i" };
  const [docs, total] = await Promise.all([
    cats.reviews.find(match as never).sort({ createdAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
    cats.reviews.countDocuments(match as never),
  ]);
  const items = await Promise.all(
    docs.map(async (r) => {
      const reviewer = await cats.users.findOne({ _id: new ObjectId(r.reviewerId) }).catch(() => null);
      const listing = await cats.listings.findOne({ _id: toObjectId(r.listingId) }).catch(() => null);
      return {
        id: idString(r._id),
        orderId: r.orderId,
        listingId: r.listingId,
        listingTitle: listing?.title ?? null,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt.toISOString(),
        reviewer: reviewer ? { name: reviewer.name, email: reviewer.email, image: reviewer.image ?? null } : null,
      };
    }),
  );
  return { items, total, page: opts.page, totalPages: Math.max(1, Math.ceil(total / opts.limit)) };
}

export async function banGuardCheck(adminId: string, targetId: string): Promise<void> {
  if (adminId === targetId) throw conflict("CANNOT_BAN_SELF", "You cannot ban yourself");
}
