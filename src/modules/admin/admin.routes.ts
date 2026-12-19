import { Router } from "express";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { collections } from "../../db/collections.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { notFound } from "../../lib/app-error.js";
import { idString, toObjectId } from "../../lib/ids.js";
import { objectIdParam, paginationQuery, validate } from "../../middleware/validate.js";
import { adminCategoriesRouter } from "../categories/categories.routes.js";
import { adminListListings } from "../listings/listings.routes.js";
import { notifySellerOfModeration, serializeListing } from "../listings/listings.service.js";
import { dismissRefundRequest, processAdminRefund } from "../payments/payments.service.js";
import { getOrderDetail } from "../orders/orders.service.js";
import { rejectInput } from "../seller-applications/seller-applications.schema.js";
import { listApplications, reviewApplication } from "../seller-applications/seller-applications.service.js";
import {
  getUserDetail,
  listAdminOrders,
  listAdminReviews,
  listSellers,
  listTransactions,
  listUsers,
  promoteToSeller,
  rejectSeller,
  sellerOverview,
  setBan,
} from "./admin.service.js";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole("admin"));

const id = objectIdParam;

// ---- Users ----
adminRouter.get("/users", validate({ query: paginationQuery.extend({ q: z.string().optional(), role: z.string().optional() }) }), async (req, res) => {
  ok(res, await listUsers((req as any).user!._id.toHexString(), req.query as never));
});

adminRouter.get("/users/:id", validate({ params: id }), async (req, res) => {
  ok(res, await getUserDetail(req.params.id as string));
});

const banInput = z.object({ banned: z.boolean() });
adminRouter.patch("/users/:id/ban", validate({ params: id, body: banInput }), async (req, res) => {
  const body = req.body as { banned: boolean };
  ok(res, await setBan((req as any).user!, req.params.id as string, body.banned));
});

adminRouter.patch("/users/:id/promote", validate({ params: id }), async (req, res) => {
  ok(res, await promoteToSeller((req as any).user!, req.params.id as string));
});

// ---- Sellers ----
adminRouter.get("/sellers", validate({ query: paginationQuery.extend({ sellerStatus: z.string().optional() }) }), async (req, res) => {
  ok(res, await listSellers(req.query as never));
});

adminRouter.patch("/sellers/:id/reject", validate({ params: id, body: rejectInput }), async (req, res) => {
  const { reason } = req.body as { reason: string };
  ok(res, await rejectSeller((req as any).user!, req.params.id as string, reason));
});

adminRouter.get("/sellers/:id/overview", validate({ params: id }), async (req, res) => {
  ok(res, await sellerOverview(req.params.id as string));
});

// ---- Applications ----
adminRouter.get("/applications", validate({ query: z.object({ status: z.string().optional() }) }), async (req, res) => {
  const q = req.query as { status?: string };
  ok(res, await listApplications(q.status));
});

adminRouter.patch("/applications/:id/approve", validate({ params: id }), async (req, res) => {
  ok(res, await reviewApplication((req as any).user!._id.toHexString(), req.params.id as string, "approved"));
});

adminRouter.patch("/applications/:id/reject", validate({ params: id, body: rejectInput }), async (req, res) => {
  const body = req.body as { reason: string };
  ok(res, await reviewApplication((req as any).user!._id.toHexString(), req.params.id as string, "rejected", body.reason));
});

// ---- Listings ----
const adminListingQuery = paginationQuery.extend({
  q: z.string().optional(),
  status: z.string().optional(),
  categoryId: z.string().optional(),
  sort: z.string().optional(),
});

adminRouter.get("/listings", validate({ query: adminListingQuery }), async (req, res) => {
  ok(res, await adminListListings(req.query as never));
});

adminRouter.patch("/listings/:id/approve", validate({ params: id }), async (req, res) => {
  const db = await getDb();
  const cats = collections(db);
  const doc = await cats.listings.findOneAndUpdate(
    { _id: toObjectId(req.params.id as string), deletedAt: null },
    { $set: { status: "approved", rejectionReason: undefined, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!doc) throw notFound("Listing not found");
  await notifySellerOfModeration(doc, true);
  ok(res, serializeListing(doc));
});

adminRouter.patch("/listings/:id/reject", validate({ params: id, body: rejectInput }), async (req, res) => {
  const body = req.body as { reason: string };
  const db = await getDb();
  const cats = collections(db);
  const doc = await cats.listings.findOneAndUpdate(
    { _id: toObjectId(req.params.id as string), deletedAt: null },
    { $set: { status: "rejected", rejectionReason: body.reason, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!doc) throw notFound("Listing not found");
  await notifySellerOfModeration(doc, false, body.reason);
  ok(res, serializeListing(doc));
});

adminRouter.patch("/listings/:id/feature", validate({ params: id }), async (req, res) => {
  const db = await getDb();
  const cats = collections(db);
  const current = await cats.listings.findOne({ _id: toObjectId(req.params.id as string), deletedAt: null });
  if (!current) throw notFound("Listing not found");
  const updated = await cats.listings.findOneAndUpdate(
    { _id: current._id },
    { $set: { isFeatured: !current.isFeatured, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) throw notFound("Listing not found");
  ok(res, serializeListing(updated));
});

adminRouter.delete("/listings/:id", validate({ params: id }), async (req, res) => {
  const db = await getDb();
  await collections(db).listings.updateOne(
    { _id: toObjectId(req.params.id as string) },
    { $set: { deletedAt: new Date() } },
  );
  ok(res, { deleted: true });
});

// ---- Categories (full CRUD) ----
adminRouter.use("/categories", adminCategoriesRouter);

// ---- Orders ----
const adminOrderQuery = paginationQuery.extend({
  q: z.string().optional(),
  status: z.string().optional(),
  paymentStatus: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  refundRequested: z.string().optional().transform((v) => v === "true"),
});

adminRouter.get("/orders", validate({ query: adminOrderQuery }), async (req, res) => {
  ok(res, await listAdminOrders(req.query as never));
});

adminRouter.get("/orders/:id", validate({ params: id }), async (req, res) => {
  ok(res, await getOrderDetail((req as any).user!, req.params.id as string));
});

adminRouter.post("/orders/:id/refund", validate({ params: id }), async (req, res) => {
  const order = await processAdminRefund(req.params.id as string, (req as any).user!._id.toHexString());
  ok(res, { id: idString(order._id), status: order.status, paymentStatus: order.paymentStatus });
});

adminRouter.post("/orders/:id/dismiss-refund", validate({ params: id }), async (req, res) => {
  const order = await dismissRefundRequest(req.params.id as string, (req as any).user!._id.toHexString());
  ok(res, { id: idString(order._id), refundRequest: order.refundRequest });
});

// ---- Transactions ----
adminRouter.get(
  "/transactions",
  validate({ query: paginationQuery.extend({ status: z.string().optional(), method: z.string().optional(), from: z.string().optional(), to: z.string().optional() }) }),
  async (req, res) => {
    ok(res, await listTransactions(req.query as never));
  },
);

// ---- Reviews ----
adminRouter.get("/reviews", validate({ query: paginationQuery.extend({ q: z.string().optional() }) }), async (req, res) => {
  ok(res, await listAdminReviews(req.query as never));
});

adminRouter.delete("/reviews/:id", validate({ params: id }), async (req, res) => {
  const db = await getDb();
  const resDel = await collections(db).reviews.deleteOne({ _id: toObjectId(req.params.id as string) });
  if (resDel.deletedCount === 0) throw notFound("Review not found");
  ok(res, { deleted: true });
});

