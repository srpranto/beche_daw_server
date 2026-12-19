import { Router } from "express";
import { z } from "zod";
import { getDb } from "../../db/client.js";
import { collections } from "../../db/collections.js";
import { requireAuth, requireApprovedSeller } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { receiptPdf } from "../../lib/pdf.js";
import { conflict, forbidden } from "../../lib/app-error.js";
import { objectIdParam, paginationQuery, validate } from "../../middleware/validate.js";
import { createOrderInput, refundRequestInput } from "./orders.schema.js";
import {
  cancelOrder,
  createOrder,
  getOrderDetail,
  getOrderForUser,
  listMyOrders,
  markDelivered,
  markShipped,
  requestRefund,
} from "./orders.service.js";
import { idString, toObjectId } from "../../lib/ids.js";

const listQuery = paginationQuery.extend({ status: z.string().optional() });

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

ordersRouter.post("/", validate({ body: createOrderInput }), async (req, res) => {
  ok(res, await createOrder((req as any).user!._id.toHexString(), req.body as never), 201);
});

ordersRouter.get("/mine", validate({ query: listQuery }), async (req, res) => {
  ok(res, await listMyOrders((req as any).user!._id.toHexString(), "buyer", req.query as never));
});

ordersRouter.get("/:id", validate({ params: objectIdParam }), async (req, res) => {
  ok(res, await getOrderDetail((req as any).user!, req.params.id as string));
});

ordersRouter.patch("/:id/cancel", validate({ params: objectIdParam }), async (req, res) => {
  ok(res, await cancelOrder((req as any).user!, req.params.id as string));
});

ordersRouter.patch("/:id/delivered", validate({ params: objectIdParam }), async (req, res) => {
  ok(res, await markDelivered((req as any).user!, req.params.id as string));
});

ordersRouter.post("/:id/refund-request", validate({ params: objectIdParam, body: refundRequestInput }), async (req, res) => {
  const body = req.body as { reason: string };
  ok(res, await requestRefund((req as any).user!, req.params.id as string, body.reason));
});

ordersRouter.get("/:id/receipt", validate({ params: objectIdParam }), async (req, res) => {
  const order = await getOrderForUser((req as any).user!, req.params.id as string);
  if (order.paymentStatus !== "paid") throw conflict("NOT_PAID", "Receipts are available for paid orders only");
  const db = await getDb();
  const payment = await collections(db).payments.findOne({
    orderId: idString(order._id),
    status: "paid",
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="bechedaw-receipt-${idString(order._id)}.pdf"`);
  const doc = receiptPdf(order, payment);
  doc.pipe(res);
  doc.end();
});

// ---- Seller sales ----
export const sellerSalesRouter = Router();
sellerSalesRouter.use(requireAuth, requireApprovedSeller);

sellerSalesRouter.get("/", validate({ query: listQuery }), async (req, res) => {
  ok(res, await listMyOrders((req as any).user!._id.toHexString(), "seller", req.query as never));
});

sellerSalesRouter.patch("/:id/ship", validate({ params: objectIdParam }), async (req, res) => {
  ok(res, await markShipped((req as any).user!._id.toHexString(), req.params.id as string));
});

sellerSalesRouter.patch("/:id/delivered", validate({ params: objectIdParam }), async (req, res) => {
  const orderId = req.params.id as string;
  const db = await getDb();
  const order = await collections(db).orders.findOne({ _id: toObjectId(orderId) });
  if (!order) throw conflict("NOT_FOUND", "Order not found");
  if (order.sellerId !== (req as any).user!._id.toHexString()) throw forbidden("NOT_YOUR_SALE", "Only the seller of this order can mark it delivered");
  ok(res, await markDelivered((req as any).user!, orderId));
});

