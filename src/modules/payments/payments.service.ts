import { ObjectId } from "mongodb";
import type Stripe from "stripe";
import { env } from "../../config/env.js";
import { getDb } from "../../db/client.js";
import { collections, type OrderDoc, type PaymentDoc } from "../../db/collections.js";
import { badRequest, conflict, forbidden, notFound } from "../../lib/app-error.js";
import { idString, newTransactionId, toObjectId } from "../../lib/ids.js";
import { getStripe } from "../../lib/stripe.js";
import { VISIBLE_STATUSES } from "../listings/listings.service.js";
import { notifyPaymentSuccess } from "../orders/orders.service.js";
import { createNotification } from "../notifications/notifications.service.js";
import { logger } from "../../lib/logger.js";

/** Create a Stripe Checkout Session. Amount always from DB order (×100 BDT minor units). */
export async function createCheckoutSession(userId: string, orderId: string): Promise<{ url: string; transactionId: string }> {
  const stripe = getStripe();
  const db = await getDb();
  const cats = collections(db);
  const order = await cats.orders.findOne({ _id: toObjectId(orderId) });
  if (!order) throw notFound("Order not found");
  if (order.buyerId !== userId) throw forbidden("NOT_YOUR_ORDER", "You can only pay for your own orders");
  if (order.status !== "pending" || order.paymentStatus !== "unpaid") {
    throw conflict("ORDER_NOT_PAYABLE", "This order cannot be paid");
  }
  const listing = await cats.listings.findOne({ _id: toObjectId(order.listingId), deletedAt: null });
  if (!listing || !VISIBLE_STATUSES.includes(listing.status)) {
    throw conflict("LISTING_UNAVAILABLE", "This listing is no longer available");
  }

  // Expire any previous unpaid session for this order (retry-payment flow).
  const previous = await cats.payments.find({ orderId, status: "pending" }).toArray();
  for (const p of previous) {
    if (p.stripeSessionId) {
      await stripe.checkout.sessions.expire(p.stripeSessionId).catch(() => undefined);
    }
    await cats.payments.updateOne({ _id: p._id }, { $set: { status: "failed" } });
  }

  const transactionId = newTransactionId();
  const payment: PaymentDoc = {
    _id: new ObjectId(),
    orderId,
    transactionId,
    amount: order.amount,
    method: "stripe",
    status: "pending",
    stripeSessionId: "",
    gatewayResponse: null,
    createdAt: new Date(),
  };
  await cats.payments.insertOne(payment);

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "bdt",
          unit_amount: order.amount * 100,
          product_data: { name: order.listingSnapshot.title },
        },
      },
    ],
    metadata: { orderId, transactionId },
    client_reference_id: transactionId,
    success_url: `${env.CLIENT_URL}/payment/success?order_id=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.CLIENT_URL}/payment/cancel?order_id=${orderId}`,
  });
  if (!session.url) throw badRequest("Stripe did not return a checkout URL");
  await cats.payments.updateOne({ _id: payment._id }, { $set: { stripeSessionId: session.id } });
  return { url: session.url, transactionId };
}

/**
 * Idempotent verification shared by POST /verify and the webhook.
 * Never trusts the client: retrieves the session from Stripe and matches
 * amount/currency/metadata against the DB order, then atomically claims
 * payment + listing. Losing a listing race auto-refunds.
 */
export async function verifyPaymentBySession(sessionId: string): Promise<OrderDoc> {
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.payment_status !== "paid") throw badRequest("Payment is not completed");
  const orderId = session.metadata?.orderId;
  const transactionId = session.metadata?.transactionId ?? session.client_reference_id ?? "";
  if (!orderId) throw badRequest("Session is missing order metadata");

  const db = await getDb();
  const cats = collections(db);
  const order = await cats.orders.findOne({ _id: toObjectId(orderId) });
  if (!order) throw notFound("Order not found");
  if (session.amount_total !== order.amount * 100) throw badRequest("Amount mismatch");
  if ((session.currency ?? "").toLowerCase() !== "bdt") throw badRequest("Currency mismatch");

  // Atomic idempotent claim: only whoever flips unpaid→paid proceeds.
  const claimed = await cats.orders.findOneAndUpdate(
    { _id: order._id, paymentStatus: { $ne: "paid" } },
    {
      $set: { paymentStatus: "paid", status: "confirmed", updatedAt: new Date() },
      $push: { statusHistory: { status: "confirmed", at: new Date(), by: order.buyerId } },
    },
    { returnDocument: "after" },
  );
  if (!claimed) return order; // already processed (double verify / webhook race)

  await cats.payments.updateOne(
    { transactionId, status: "pending" },
    { $set: { status: "paid", gatewayResponse: serializeSession(session) } },
  );

  // Atomic listing claim — if another buyer won the race, refund automatically.
  const listingClaim = await cats.listings.findOneAndUpdate(
    { _id: toObjectId(order.listingId), status: { $in: VISIBLE_STATUSES } },
    { $set: { status: "sold", updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!listingClaim) {
    await autoRefund(stripe, claimed, "Listing was sold to another buyer");
    throw conflict("LISTING_SOLD", "This listing was just sold to another buyer. Your payment was refunded.");
  }

  await notifyPaymentSuccess(claimed);
  return claimed;
}

function serializeSession(session: Stripe.Checkout.Session): Record<string, unknown> {
  return {
    id: session.id,
    payment_status: session.payment_status,
    amount_total: session.amount_total,
    currency: session.currency,
    payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null,
  };
}

async function autoRefund(stripe: Stripe, order: OrderDoc, _reason: string): Promise<void> {
  const db = await getDb();
  const cats = collections(db);
  const payment = await cats.payments.findOne({ orderId: idString(order._id), status: "paid" });
  await refundViaStripe(stripe, payment);
  await cats.orders.updateOne(
    { _id: order._id },
    {
      $set: { status: "refunded", paymentStatus: "refunded", refundRequest: null, updatedAt: new Date() },
      $push: { statusHistory: { status: "refunded", at: new Date(), by: "system" } },
    },
  );
  await createNotification({
    userId: order.buyerId,
    type: "payment_refunded",
    title: "Payment refunded",
    body: "The listing sold to another buyer before your payment completed, so your payment was automatically refunded.",
    link: "/dashboard/user/orders",
  });
}

export async function refundViaStripe(stripe: Stripe, payment: PaymentDoc | null): Promise<void> {
  if (!payment) return;
  const intent = (payment.gatewayResponse as { payment_intent?: string } | null)?.payment_intent;
  if (intent) {
    await stripe.refunds.create({ payment_intent: intent }).catch((err: unknown) => {
      logger.error("Stripe refund failed", err);
    });
  }
}

/** Admin refund: Stripe Refund API → order/payment refunded → listing relisted. */
export async function processAdminRefund(orderId: string, adminId: string): Promise<OrderDoc> {
  const stripe = getStripe();
  const db = await getDb();
  const cats = collections(db);
  const order = await cats.orders.findOne({ _id: toObjectId(orderId) });
  if (!order) throw notFound("Order not found");
  if (order.paymentStatus !== "paid") throw conflict("NOT_PAID", "Only paid orders can be refunded");

  const payment = await cats.payments.findOneAndUpdate(
    { orderId, status: "paid" },
    { $set: { status: "refunded" } },
    { returnDocument: "after" },
  );
  await refundViaStripe(stripe, payment);

  const updated = await cats.orders.findOneAndUpdate(
    { _id: order._id },
    {
      $set: { status: "refunded", paymentStatus: "refunded", refundRequest: null, updatedAt: new Date() },
      $push: { statusHistory: { status: "refunded", at: new Date(), by: adminId } },
    },
    { returnDocument: "after" },
  );
  if (!updated) throw notFound("Order not found");

  await cats.listings.updateOne(
    { _id: toObjectId(order.listingId), status: "sold" },
    { $set: { status: "approved", updatedAt: new Date() } },
  );
  await createNotification({
    userId: order.buyerId,
    type: "refund_processed",
    title: "Refund processed",
    body: `Your refund for "${order.listingSnapshot.title}" has been processed.`,
    link: "/dashboard/user/orders",
  });
  await createNotification({
    userId: order.sellerId,
    type: "refund_processed",
    title: "Order refunded",
    body: `The order for "${order.listingSnapshot.title}" was refunded by an admin. The listing is available again.`,
    link: "/dashboard/seller/listings",
  });
  return updated;
}

export async function dismissRefundRequest(orderId: string, adminId: string): Promise<OrderDoc> {
  const db = await getDb();
  const cats = collections(db);
  const updated = await cats.orders.findOneAndUpdate(
    { _id: toObjectId(orderId) },
    {
      $set: { refundRequest: null, updatedAt: new Date() },
      $push: { statusHistory: { status: "confirmed", at: new Date(), by: adminId } },
    },
    { returnDocument: "after" },
  );
  if (!updated) throw notFound("Order not found");
  await createNotification({
    userId: updated.buyerId,
    type: "refund_dismissed",
    title: "Refund request dismissed",
    body: `Your refund request for "${updated.listingSnapshot.title}" was reviewed and dismissed.`,
    link: "/dashboard/user/orders",
  });
  return updated;
}

export function serializePayment(doc: PaymentDoc) {
  return {
    id: idString(doc._id),
    orderId: doc.orderId,
    transactionId: doc.transactionId,
    amount: doc.amount,
    method: doc.method,
    status: doc.status,
    stripeSessionId: doc.stripeSessionId,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function listMyPayments(userId: string, side: "buyer" | "seller" = "buyer") {
  const db = await getDb();
  const cats = collections(db);
  const filter = side === "seller" ? { sellerId: userId } : { buyerId: userId };
  const orders = await cats.orders.find(filter).project({ _id: 1 }).toArray();
  const orderIds = orders.map((o) => idString(o._id));
  const payments = await cats.payments.find({ orderId: { $in: orderIds } }).sort({ createdAt: -1 }).toArray();
  return payments.map(serializePayment);
}
