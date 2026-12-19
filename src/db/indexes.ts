import type { Db } from "mongodb";
import { logger } from "../lib/logger.js";

let ensured: Promise<void> | null = null;

/** Memoized, idempotent index setup (runs once per process). */
export function ensureIndexes(db: Db): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await Promise.all([
        db.collection("categories").createIndex({ slug: 1 }, { unique: true }),
        db.collection("categories").createIndex({ isActive: 1 }),
        db.collection("listings").createIndex({ status: 1, categoryId: 1, price: 1 }),
        db.collection("listings").createIndex({ status: 1, createdAt: -1 }),
        db.collection("listings").createIndex({ status: 1, views: -1 }),
        db.collection("listings").createIndex({ sellerId: 1, status: 1 }),
        db.collection("listings").createIndex({ title: 1 }),
        db.collection("orders").createIndex({ buyerId: 1, createdAt: -1 }),
        db.collection("orders").createIndex({ sellerId: 1, createdAt: -1 }),
        db.collection("orders").createIndex({ listingId: 1 }),
        db.collection("orders").createIndex({ status: 1, paymentStatus: 1 }),
        db.collection("payments").createIndex({ transactionId: 1 }, { unique: true }),
        db.collection("payments").createIndex({ stripeSessionId: 1 }),
        // One successful payment per order, DB-enforced.
        db.collection("payments").createIndex(
          { orderId: 1 },
          { unique: true, partialFilterExpression: { status: "paid" }, name: "one_paid_payment_per_order" },
        ),
        db.collection("reviews").createIndex({ orderId: 1 }, { unique: true }),
        db.collection("reviews").createIndex({ sellerId: 1 }),
        db.collection("reviews").createIndex({ listingId: 1 }),
        // No duplicate pending seller applications.
        db.collection("sellerApplications").createIndex(
          { userId: 1 },
          { unique: true, partialFilterExpression: { status: "pending" }, name: "one_pending_application_per_user" },
        ),
        db.collection("sellerApplications").createIndex({ status: 1, createdAt: -1 }),
        db.collection("notifications").createIndex({ userId: 1, isRead: 1, createdAt: -1 }),
      ]);
      logger.info("MongoDB indexes ensured");
    })().catch((err: unknown) => {
      ensured = null;
      logger.error("ensureIndexes failed", err);
      throw err;
    });
  }
  return ensured;
}
