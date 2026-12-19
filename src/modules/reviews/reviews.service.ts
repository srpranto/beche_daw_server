import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections, type ReviewDoc } from "../../db/collections.js";
import { conflict, forbidden, notFound } from "../../lib/app-error.js";
import { idString, toObjectId } from "../../lib/ids.js";
import { createNotification } from "../notifications/notifications.service.js";
import type { ReviewInput } from "./reviews.schema.js";

export function serializeReview(doc: ReviewDoc) {
  return {
    id: idString(doc._id),
    orderId: doc.orderId,
    reviewerId: doc.reviewerId,
    sellerId: doc.sellerId,
    listingId: doc.listingId,
    rating: doc.rating,
    comment: doc.comment,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function createReview(reviewerId: string, input: ReviewInput) {
  const db = await getDb();
  const cats = collections(db);
  const order = await cats.orders.findOne({ _id: toObjectId(input.orderId) });
  if (!order) throw notFound("Order not found");
  if (order.buyerId !== reviewerId) throw forbidden("NOT_YOUR_ORDER", "You can only review your own orders");
  if (order.status !== "delivered" || order.paymentStatus !== "paid") {
    throw conflict("ORDER_NOT_DELIVERED", "You can only review delivered orders");
  }
  const existing = await cats.reviews.findOne({ orderId: input.orderId });
  if (existing) throw conflict("ALREADY_REVIEWED", "You have already reviewed this order");

  const doc: ReviewDoc = {
    _id: new ObjectId(),
    orderId: input.orderId,
    reviewerId,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating: input.rating,
    comment: input.comment,
    createdAt: new Date(),
  };
  try {
    await cats.reviews.insertOne(doc);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict("ALREADY_REVIEWED", "You have already reviewed this order");
    throw err;
  }
  await createNotification({
    userId: order.sellerId,
    type: "review_received",
    title: "New review received",
    body: `You received a ${input.rating}-star review for "${order.listingSnapshot.title}".`,
    link: `/listings/${order.listingId}`,
  });
  return serializeReview(doc);
}

export async function listMyReviews(reviewerId: string) {
  const db = await getDb();
  const docs = await collections(db).reviews.find({ reviewerId }).sort({ createdAt: -1 }).toArray();
  return docs.map(serializeReview);
}

/** Testimonials derivation: rating ≥4, comment ≥20 chars, latest 6 (§7/§11). */
export async function listTestimonials() {
  const db = await getDb();
  const cats = collections(db);
  const docs = await cats.reviews
    .aggregate([
      { $match: { rating: { $gte: 4 } } },
      { $addFields: { commentLength: { $strLenCP: "$comment" } } },
      { $match: { commentLength: { $gte: 20 } } },
      { $sort: { createdAt: -1 } },
      { $limit: 6 },
      {
        $lookup: {
          from: "users",
          let: { uid: "$reviewerId" },
          pipeline: [
            { $match: { $expr: { $eq: [{ $toString: "$_id" }, "$$uid"] } } },
            { $project: { name: 1, image: 1 } },
          ],
          as: "reviewer",
        },
      },
      { $addFields: { reviewer: { $first: "$reviewer" } } },
    ])
    .toArray();
  return docs.map((r) => ({
    id: idString(r._id),
    rating: r.rating as number,
    comment: r.comment as string,
    createdAt: (r.createdAt as Date).toISOString(),
    reviewer: (r.reviewer as { name?: string; image?: string | null } | undefined) ?? null,
    listingId: r.listingId as string,
  }));
}
