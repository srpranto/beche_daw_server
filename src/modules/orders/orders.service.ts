import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections, type OrderDoc, type OrderStatus, type UserDoc } from "../../db/collections.js";
import { conflict, forbidden, notFound } from "../../lib/app-error.js";
import { idString, toObjectId } from "../../lib/ids.js";
import { emailTemplates, sendEmail } from "../../lib/mailer.js";
import { createNotification, findNotificationOwnerIds } from "../notifications/notifications.service.js";
import { VISIBLE_STATUSES } from "../listings/listings.service.js";
import type { CreateOrderInput } from "./orders.schema.js";

export function serializeOrder(doc: OrderDoc, extra?: Record<string, unknown>) {
  return {
    id: idString(doc._id),
    buyerId: doc.buyerId,
    sellerId: doc.sellerId,
    listingId: doc.listingId,
    amount: doc.amount,
    status: doc.status,
    paymentStatus: doc.paymentStatus,
    shippingAddress: doc.shippingAddress,
    listingSnapshot: doc.listingSnapshot,
    statusHistory: doc.statusHistory.map((h) => ({ status: h.status, at: h.at.toISOString(), by: h.by })),
    refundRequest: doc.refundRequest
      ? { reason: doc.refundRequest.reason, at: doc.refundRequest.at.toISOString(), by: doc.refundRequest.by }
      : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    ...extra,
  };
}

async function enrichOrders(docs: OrderDoc[]) {
  const db = await getDb();
  const cats = collections(db);
  return Promise.all(
    docs.map(async (doc) => {
      const [buyer, seller] = await Promise.all([
        cats.users.findOne({ _id: new ObjectId(doc.buyerId) }).catch(() => null),
        cats.users.findOne({ _id: new ObjectId(doc.sellerId) }).catch(() => null),
      ]);
      const person = (u: UserDoc | null) =>
        u ? { id: idString(u._id), name: u.name, email: u.email, image: u.image ?? null, phone: u.phone ?? null } : null;
      return serializeOrder(doc, { buyer: person(buyer), seller: person(seller) });
    }),
  );
}

/** Amount always read from DB — client-supplied price is ignored (never in schema). */
export async function createOrder(buyerId: string, input: CreateOrderInput) {
  const db = await getDb();
  const cats = collections(db);
  const listing = await cats.listings.findOne({ _id: toObjectId(input.listingId), deletedAt: null });
  if (!listing) throw notFound("Listing not found");
  if (listing.sellerId === buyerId) throw forbidden("OWN_LISTING", "You cannot buy your own listing");
  if (!VISIBLE_STATUSES.includes(listing.status)) {
    throw conflict("LISTING_UNAVAILABLE", listing.status === "sold" ? "This listing has already been sold" : "This listing is not available for purchase");
  }
  const existing = await cats.orders.findOne({
    listingId: input.listingId,
    buyerId,
    status: "pending",
    paymentStatus: "unpaid",
  });
  if (existing) return serializeOrder(existing);

  const now = new Date();
  const doc: OrderDoc = {
    _id: new ObjectId(),
    buyerId,
    sellerId: listing.sellerId,
    listingId: input.listingId,
    amount: listing.price,
    status: "pending",
    paymentStatus: "unpaid",
    shippingAddress: input.shippingAddress,
    listingSnapshot: {
      title: listing.title,
      image: listing.images[0] ?? "",
      price: listing.price,
      condition: listing.condition,
    },
    statusHistory: [{ status: "pending", at: now, by: buyerId }],
    refundRequest: null,
    createdAt: now,
    updatedAt: now,
  };
  await cats.orders.insertOne(doc);
  return serializeOrder(doc);
}

export async function getOrderForUser(user: UserDoc, id: string): Promise<OrderDoc> {
  const db = await getDb();
  const order = await collections(db).orders.findOne({ _id: toObjectId(id) });
  if (!order) throw notFound("Order not found");
  const uid = user._id.toHexString();
  if (user.role !== "admin" && order.buyerId !== uid && order.sellerId !== uid) {
    throw forbidden("NOT_YOUR_ORDER", "You do not have access to this order");
  }
  return order;
}

export async function getOrderDetail(user: UserDoc, id: string) {
  const order = await getOrderForUser(user, id);
  const [enriched] = await enrichOrders([order]);
  const db = await getDb();
  const review = await collections(db).reviews.findOne({ orderId: idString(order._id) });
  return { ...enriched, hasReview: Boolean(review) };
}

export async function listMyOrders(userId: string, side: "buyer" | "seller", opts: { page: number; limit: number; status?: string }) {
  const db = await getDb();
  const cats = collections(db).orders;
  const filter: Record<string, unknown> = side === "buyer" ? { buyerId: userId } : { sellerId: userId };
  if (opts.status) filter["status"] = opts.status;
  const [docs, total] = await Promise.all([
    cats.find(filter as never).sort({ createdAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
    cats.countDocuments(filter as never),
  ]);
  return { items: await enrichOrders(docs), total, page: opts.page, totalPages: Math.max(1, Math.ceil(total / opts.limit)) };
}

async function transition(
  order: OrderDoc,
  to: OrderStatus,
  by: string,
  allowedFrom: OrderStatus[],
  code: string,
  message: string,
): Promise<OrderDoc> {
  if (!allowedFrom.includes(order.status)) throw conflict(code, message);
  const db = await getDb();
  const res = await collections(db).orders.findOneAndUpdate(
    { _id: order._id, status: { $in: allowedFrom } },
    {
      $set: { status: to, updatedAt: new Date() },
      $push: { statusHistory: { status: to, at: new Date(), by } },
    },
    { returnDocument: "after" },
  );
  if (!res) throw conflict(code, message);
  return res;
}

export async function cancelOrder(user: UserDoc, id: string) {
  const order = await getOrderForUser(user, id);
  if (order.buyerId !== user._id.toHexString() && user.role !== "admin") {
    throw forbidden("NOT_YOUR_ORDER", "Only the buyer can cancel this order");
  }
  if (order.paymentStatus !== "unpaid") throw conflict("ALREADY_PAID", "Paid orders cannot be cancelled this way — request a refund");
  const updated = await transition(order, "cancelled", user._id.toHexString(), ["pending"], "ORDER_NOT_CANCELLABLE", "Only pending unpaid orders can be cancelled");
  await createNotification({
    userId: order.sellerId,
    type: "order_cancelled",
    title: "Order cancelled",
    body: `Order for "${order.listingSnapshot.title}" was cancelled by the buyer.`,
    link: "/dashboard/seller/sales",
  });
  return serializeOrder(updated);
}

export async function markDelivered(user: UserDoc, id: string) {
  const order = await getOrderForUser(user, id);
  const uid = user._id.toHexString();
  if (order.buyerId !== uid && order.sellerId !== uid && user.role !== "admin") {
    throw forbidden("NOT_YOUR_ORDER", "You cannot update this order");
  }
  const updated = await transition(order, "delivered", uid, ["shipped"], "ORDER_NOT_SHIPPED", "Only shipped orders can be marked delivered");
  const other = order.buyerId === uid ? order.sellerId : order.buyerId;
  await createNotification({
    userId: other,
    type: "order_delivered",
    title: "Order delivered",
    body: `Order for "${order.listingSnapshot.title}" was marked delivered.`,
    link: other === order.buyerId ? "/dashboard/user/orders" : "/dashboard/seller/sales",
  });
  return serializeOrder(updated);
}

export async function markShipped(userId: string, id: string) {
  const db = await getDb();
  const order = await collections(db).orders.findOne({ _id: toObjectId(id) });
  if (!order) throw notFound("Order not found");
  if (order.sellerId !== userId) throw forbidden("NOT_YOUR_SALE", "Only the seller of this order can mark it shipped");
  const updated = await transition(order, "shipped", userId, ["confirmed"], "ORDER_NOT_CONFIRMED", "Only confirmed (paid) orders can be marked shipped");
  await createNotification({
    userId: order.buyerId,
    type: "order_shipped",
    title: "Order shipped",
    body: `Your order for "${order.listingSnapshot.title}" has been shipped.`,
    link: "/dashboard/user/orders",
  });
  return serializeOrder(updated);
}

export async function requestRefund(user: UserDoc, id: string, reason: string) {
  const order = await getOrderForUser(user, id);
  if (order.buyerId !== user._id.toHexString()) throw forbidden("NOT_YOUR_ORDER", "Only the buyer can request a refund");
  if (order.paymentStatus !== "paid") throw conflict("NOT_PAID", "Only paid orders can request a refund");
  if (order.status === "refunded" || order.status === "cancelled") throw conflict("ORDER_CLOSED", "This order can no longer request a refund");
  const db = await getDb();
  const updated = await collections(db).orders.findOneAndUpdate(
    { _id: order._id },
    { $set: { refundRequest: { reason, at: new Date(), by: user._id.toHexString() }, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) throw notFound("Order not found");
  const adminIds = await findNotificationOwnerIds();
  await Promise.all(
    adminIds.map((adminId) =>
      createNotification({
        userId: adminId,
        type: "refund_requested",
        title: "Refund requested",
        body: `Refund requested for order ${idString(order._id)}: ${reason}`,
        link: "/dashboard/admin/orders",
      }),
    ),
  );
  return serializeOrder(updated);
}

export async function notifyPaymentSuccess(order: OrderDoc): Promise<void> {
  await createNotification({
    userId: order.buyerId,
    type: "payment_success",
    title: "Payment successful",
    body: `Payment for "${order.listingSnapshot.title}" was successful.`,
    link: "/dashboard/user/orders",
  });
  await createNotification({
    userId: order.sellerId,
    type: "order_placed",
    title: "New order received",
    body: `You received a paid order for "${order.listingSnapshot.title}". Please ship it soon.`,
    link: "/dashboard/seller/sales",
  });
  const db = await getDb();
  const buyer = await collections(db).users.findOne({ _id: new ObjectId(order.buyerId) });
  const seller = await collections(db).users.findOne({ _id: new ObjectId(order.sellerId) });
  if (buyer?.email) sendEmail(buyer.email, "Payment successful", emailTemplates.paymentSuccess(order.listingSnapshot.title, order.amount));
  if (seller?.email) sendEmail(seller.email, "New order received", emailTemplates.orderPlaced(order.listingSnapshot.title));
}
