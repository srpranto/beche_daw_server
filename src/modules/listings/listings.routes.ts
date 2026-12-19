import { Router } from "express";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { collections } from "../../db/collections.js";
import { requireAuth, requireApprovedSeller } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { objectIdParam, paginationQuery, validate } from "../../middleware/validate.js";
import { idString, toObjectId } from "../../lib/ids.js";
import { notFound } from "../../lib/app-error.js";
import { listingInput, listingQuery } from "./listings.schema.js";
import {
  createListing,
  deleteListingOwned,
  getListingDetail,
  getListingReviews,
  getOwnListing,
  listSellerListings,
  searchListings,
  serializeListing,
  updateListing,
  VISIBLE_STATUSES,
} from "./listings.service.js";

export const listingsRouter = Router();

listingsRouter.get("/", validate({ query: listingQuery }), async (req, res) => {
  ok(res, await searchListings(req.query as never));
});

listingsRouter.get("/:id", validate({ params: objectIdParam }), async (req, res) => {
  ok(res, await getListingDetail(req.params.id as string));
});

listingsRouter.get("/:id/reviews", validate({ params: objectIdParam }), async (req, res) => {
  ok(res, await getListingReviews(req.params.id as string));
});

// ---- Seller (approved only) ----
export const sellerListingsRouter = Router();
sellerListingsRouter.use(requireAuth, requireApprovedSeller);

const sellerListQuery = paginationQuery.extend({
  q: z.string().trim().max(120).optional(),
  status: z.enum(["pending", "approved", "rejected", "sold", "active"]).optional(),
});

sellerListingsRouter.get("/", validate({ query: sellerListQuery }), async (req, res) => {
  const q = req.query as unknown as { q?: string; status?: string; page: number; limit: number };
  ok(res, await listSellerListings((req as any).user!._id.toHexString(), q));
});

sellerListingsRouter.post("/", validate({ body: listingInput }), async (req, res) => {
  ok(res, await createListing((req as any).user!._id.toHexString(), req.body as never), 201);
});

sellerListingsRouter.get("/:id", validate({ params: objectIdParam }), async (req, res) => {
  const doc = await getOwnListing((req as any).user!._id.toHexString(), req.params.id as string);
  if (doc.deletedAt) throw notFound("Listing not found");
  ok(res, serializeListing(doc));
});

sellerListingsRouter.patch(
  "/:id",
  validate({ params: objectIdParam, body: listingInput.partial() }),
  async (req, res) => {
    const doc = await updateListing((req as any).user!._id.toHexString(), req.params.id as string, req.body as never);
    ok(res, serializeListing(doc));
  },
);

sellerListingsRouter.delete("/:id", validate({ params: objectIdParam }), async (req, res) => {
  await deleteListingOwned((req as any).user!._id.toHexString(), req.params.id as string);
  ok(res, { deleted: true });
});

// ---- Admin moderation (mounted under /admin/listings) ----
export const adminListingsRouter = Router();

export async function adminListListings(opts: {
  q?: string;
  status?: string;
  categoryId?: string;
  sort?: string;
  page: number;
  limit: number;
}) {
  const db = await getDb();
  const cats = collections(db);
  const match: Record<string, unknown> = { deletedAt: null };
  if (opts.status) match["status"] = opts.status;
  if (opts.categoryId) match["categoryId"] = opts.categoryId;
  if (opts.q) match["$or"] = [{ title: { $regex: opts.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }];
  const sort: Record<string, 1 | -1> =
    opts.sort === "price_asc" ? { price: 1 } : opts.sort === "price_desc" ? { price: -1 } : opts.sort === "popular" ? { views: -1 } : { createdAt: -1 };
  const [docs, total] = await Promise.all([
    cats.listings.find(match as never).sort(sort).skip((opts.page - 1) * opts.limit).limit(opts.limit).toArray(),
    cats.listings.countDocuments(match as never),
  ]);
  return {
    items: await Promise.all(
      docs.map(async (d) => {
        const seller = await cats.users.findOne({ _id: toObjectId(d.sellerId) }).catch(() => null);
        const category = await cats.categories.findOne({ _id: toObjectId(d.categoryId) }).catch(() => null);
        return serializeListing(d, {
          seller: seller ? { name: seller.name, image: seller.image ?? null } : null,
          category: category ? { name: category.name, slug: category.slug } : null,
        });
      }),
    ),
    total,
    page: opts.page,
    totalPages: Math.max(1, Math.ceil(total / opts.limit)),
  };
}

export async function visibleListingOrThrow(id: string) {
  const db = await getDb();
  const doc = await collections(db).listings.findOne({ _id: toObjectId(id), deletedAt: null });
  if (!doc || (!VISIBLE_STATUSES.includes(doc.status) && doc.status !== "sold")) throw notFound("Listing not found");
  return doc;
}

export const adminListingId = (doc: { _id: unknown }): string => idString(doc._id);

