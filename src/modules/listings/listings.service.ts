import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections, type ListingDoc, type ListingStatus } from "../../db/collections.js";
import { badRequest, conflict, notFound } from "../../lib/app-error.js";
import { escapeRegExp, idString, toObjectId } from "../../lib/ids.js";
import { createNotification } from "../notifications/notifications.service.js";
import { emailTemplates, sendEmail } from "../../lib/mailer.js";
import type { ListingInput, ListingQuery } from "./listings.schema.js";

export const VISIBLE_STATUSES: ListingStatus[] = ["approved", "active"];
export const LOCATIONS = ["Dhaka", "Chattogram", "Sylhet", "Khulna", "Rajshahi", "Barishal", "Mymensingh", "Rangpur", "Cumilla", "Narayanganj"] as const;

const sortStage = (sort: ListingQuery["sort"]): Record<string, 1 | -1> => {
  switch (sort) {
    case "price_asc":
      return { price: 1 };
    case "price_desc":
      return { price: -1 };
    case "popular":
      return { views: -1, createdAt: -1 };
    default:
      return { createdAt: -1 };
  }
};

interface SellerRef {
  _id: unknown;
  name?: string;
  image?: string | null;
  createdAt?: Date;
}

export function serializeListing(doc: ListingDoc, extra?: Record<string, unknown>) {
  return {
    id: idString(doc._id),
    title: doc.title,
    description: doc.description,
    images: doc.images,
    price: doc.price,
    categoryId: doc.categoryId,
    condition: doc.condition,
    location: doc.location,
    sellerId: doc.sellerId,
    status: doc.status,
    rejectionReason: doc.rejectionReason ?? null,
    isFeatured: doc.isFeatured,
    views: doc.views,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    ...extra,
  };
}

/** §12 — one aggregation: $match → $facet { items (lookup seller/category), meta (count) }. */
export async function searchListings(query: ListingQuery) {
  if (query.minPrice !== undefined && query.maxPrice !== undefined && query.minPrice > query.maxPrice) {
    throw badRequest("minPrice must be less than or equal to maxPrice");
  }
  const db = await getDb();
  const cats = collections(db);

  let categoryId: string | undefined;
  if (query.category) {
    const cat = await cats.categories.findOne({ slug: query.category });
    categoryId = cat ? idString(cat._id) : "__none__";
  }

  const match: Record<string, unknown> = {
    status: { $in: VISIBLE_STATUSES },
    deletedAt: null,
  };
  if (categoryId) match["categoryId"] = categoryId;
  if (query.minPrice !== undefined) match["price"] = { ...(match["price"] as object), $gte: query.minPrice };
  if (query.maxPrice !== undefined) match["price"] = { ...(match["price"] as object | undefined), $lte: query.maxPrice };
  if (query.condition && query.condition.length > 0) match["condition"] = { $in: query.condition };
  if (query.location) match["location"] = query.location;
  if (query.featured) match["isFeatured"] = true;
  if (query.q) {
    const rx = { $regex: escapeRegExp(query.q), $options: "i" };
    match["$or"] = [{ title: rx }, { description: rx }];
  }

  const skip = (query.page - 1) * query.limit;
  const pipeline: Record<string, unknown>[] = [
    { $match: match as never },
    {
      $facet: {
        items: [
          { $sort: sortStage(query.sort) },
          { $skip: skip },
          { $limit: query.limit },
          {
            $lookup: {
              from: "users",
              let: { sellerId: "$sellerId" },
              pipeline: [
                { $match: { $expr: { $eq: [{ $toString: "$_id" }, "$$sellerId"] } } },
                { $project: { name: 1, image: 1 } },
              ],
              as: "seller",
            },
          },
          {
            $lookup: {
              from: "categories",
              let: { catId: "$categoryId" },
              pipeline: [
                { $match: { $expr: { $eq: [{ $toString: "$_id" }, "$$catId"] } } },
                { $project: { name: 1, slug: 1 } },
              ],
              as: "category",
            },
          },
          { $addFields: { seller: { $first: "$seller" }, category: { $first: "$category" } } },
        ],
        meta: [{ $count: "total" }],
      },
    },
  ];

  const [result] = await cats.listings.aggregate<{ items: ListingDoc[]; meta: { total: number }[] }>(pipeline as never).toArray();
  const total = result?.meta[0]?.total ?? 0;
  const items = (result?.items ?? []).map((doc) => {
    const raw = doc as ListingDoc & { seller?: SellerRef; category?: { name?: string; slug?: string } };
    return serializeListing(doc, {
      seller: raw.seller ? { name: raw.seller.name ?? "Seller", image: raw.seller.image ?? null } : null,
      category: raw.category ?? null,
    });
  });
  return { items, total, page: query.page, totalPages: Math.max(1, Math.ceil(total / query.limit)) };
}

export async function getListingDetail(id: string) {
  const db = await getDb();
  const cats = collections(db);
  const doc = await cats.listings.findOne({ _id: toObjectId(id), deletedAt: null });
  if (!doc || (doc.status !== "sold" && !VISIBLE_STATUSES.includes(doc.status))) {
    throw notFound("Listing not found");
  }
  await cats.listings.updateOne({ _id: doc._id }, { $inc: { views: 1 } });

  const [seller, category, trust] = await Promise.all([
    cats.users.findOne({ _id: new ObjectId(doc.sellerId) }).catch(() => null),
    cats.categories.findOne({ _id: toObjectId(doc.categoryId) }).catch(() => null),
    cats.reviews
      .aggregate<{ avgRating: number; reviewCount: number }>([
        { $match: { sellerId: doc.sellerId } },
        { $group: { _id: null, avgRating: { $avg: "$rating" }, reviewCount: { $sum: 1 } } },
      ])
      .toArray(),
  ]);
  const t = trust[0];
  return serializeListing({ ...doc, views: doc.views + 1 }, {
    category: category ? { id: idString(category._id), name: category.name, slug: category.slug } : null,
    seller: seller
      ? {
          id: idString(seller._id),
          name: seller.name,
          image: seller.image ?? null,
          location: doc.location,
          memberSince: seller.createdAt.toISOString(),
          avgRating: t ? Math.round(t.avgRating * 10) / 10 : null,
          reviewCount: t?.reviewCount ?? 0,
        }
      : null,
  });
}

export async function getListingReviews(listingId: string) {
  const db = await getDb();
  const cats = collections(db);
  const reviews = await cats.reviews
    .aggregate([
      { $match: { listingId } },
      { $sort: { createdAt: -1 } },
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
  return reviews.map((r) => ({
    id: idString(r._id),
    rating: r.rating as number,
    comment: r.comment as string,
    createdAt: (r.createdAt as Date).toISOString(),
    reviewer: (r.reviewer as { name?: string; image?: string | null } | undefined) ?? null,
  }));
}

async function assertCategoryActive(categoryId: string): Promise<void> {
  const db = await getDb();
  const cat = await collections(db).categories.findOne({ _id: toObjectId(categoryId), isActive: true });
  if (!cat) throw badRequest("Category does not exist or is inactive");
}

export async function createListing(sellerId: string, input: ListingInput) {
  await assertCategoryActive(input.categoryId);
  const db = await getDb();
  const doc: ListingDoc = {
    _id: new ObjectId(),
    title: input.title,
    description: input.description,
    images: input.images,
    price: input.price,
    categoryId: input.categoryId,
    condition: input.condition,
    location: input.location,
    sellerId,
    status: "pending",
    isFeatured: false,
    views: 0,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  await collections(db).listings.insertOne(doc);
  return serializeListing(doc);
}

export async function listSellerListings(
  sellerId: string,
  opts: { q?: string; status?: string; page: number; limit: number },
) {
  const db = await getDb();
  const match: Record<string, unknown> = { sellerId, deletedAt: null };
  if (opts.status) match["status"] = opts.status;
  if (opts.q) match["title"] = { $regex: escapeRegExp(opts.q), $options: "i" };
  const cats = collections(db).listings;
  const [docs, total] = await Promise.all([
    cats.find(match as never).sort({ createdAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
    cats.countDocuments(match as never),
  ]);
  return { items: docs.map((d) => serializeListing(d)), total, page: opts.page, totalPages: Math.max(1, Math.ceil(total / opts.limit)) };
}

export async function getOwnListing(sellerId: string, id: string): Promise<ListingDoc> {
  const db = await getDb();
  const doc = await collections(db).listings.findOne({ _id: toObjectId(id), sellerId, deletedAt: null });
  if (!doc) throw notFound("Listing not found");
  return doc;
}

export async function updateListing(sellerId: string, id: string, input: Partial<ListingInput>): Promise<ListingDoc> {
  const db = await getDb();
  const cats = collections(db);
  const existing = await getOwnListing(sellerId, id);

  const hasActiveOrder = await cats.orders.countDocuments({
    listingId: id,
    status: { $in: ["confirmed", "shipped"] },
  });
  if (hasActiveOrder > 0) throw conflict("ORDER_IN_FLIGHT", "This listing has an order in transit and cannot be edited");

  if (input.categoryId) await assertCategoryActive(input.categoryId);

  const patch: Partial<ListingDoc> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.description !== undefined) patch.description = input.description;
  if (input.images !== undefined) patch.images = input.images;
  if (input.price !== undefined) patch.price = input.price;
  if (input.categoryId !== undefined) patch.categoryId = input.categoryId;
  if (input.condition !== undefined) patch.condition = input.condition;
  if (input.location !== undefined) patch.location = input.location;
  // Any content edit goes back through moderation.
  patch.status = "pending";
  patch.rejectionReason = undefined;
  patch.updatedAt = new Date();

  const res = await cats.listings.findOneAndUpdate({ _id: existing._id }, { $set: patch }, { returnDocument: "after" });
  if (!res) throw notFound("Listing not found");

  // Price-drop alerts for wishlisted users (§14).
  if (input.price !== undefined && input.price < existing.price) {
    const wishers = await cats.users.find({ wishlist: id }).project({ _id: 1, email: 1 }).toArray();
    await Promise.all(
      wishers.map((w) =>
        createNotification({
          userId: idString(w._id),
          type: "price_drop",
          title: "Price drop on your wishlist",
          body: `"${res.title}" is now ৳${input.price!.toLocaleString("en-BD")} (was ৳${existing.price.toLocaleString("en-BD")}).`,
          link: `/listings/${id}`,
        }),
      ),
    );
  }
  return res;
}

export async function deleteListingOwned(sellerId: string, id: string): Promise<void> {
  const doc = await getOwnListing(sellerId, id);
  const db = await getDb();
  await collections(db).listings.updateOne({ _id: doc._id }, { $set: { deletedAt: new Date() } });
}

export async function notifySellerOfModeration(doc: ListingDoc, approved: boolean, reason?: string): Promise<void> {
  await createNotification({
    userId: doc.sellerId,
    type: approved ? "listing_approved" : "listing_rejected",
    title: approved ? "Listing approved" : "Listing rejected",
    body: approved
      ? `"${doc.title}" is now live on Bechedaw.`
      : `"${doc.title}" was rejected.${reason ? ` Reason: ${reason}` : ""}`,
    link: "/dashboard/seller/listings",
  });
  const db = await getDb();
  const seller = await collections(db).users.findOne({ _id: new ObjectId(doc.sellerId) });
  if (seller?.email) {
    sendEmail(
      seller.email,
      approved ? "Your listing was approved" : "Your listing was rejected",
      approved ? emailTemplates.listingApproved(doc.title) : emailTemplates.listingRejected(doc.title, reason),
    );
  }
}
