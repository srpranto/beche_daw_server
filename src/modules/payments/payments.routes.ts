import { Router, type Request, type Response } from "express";
import { env } from "../../config/env.js";
import { getDb } from "../../db/client.js";
import { collections } from "../../db/collections.js";
import { requireAuth } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { badRequest } from "../../lib/app-error.js";
import { idString } from "../../lib/ids.js";
import { logger } from "../../lib/logger.js";
import { getStripe } from "../../lib/stripe.js";
import { paymentLimiter } from "../../middleware/rate-limit.js";
import { validate } from "../../middleware/validate.js";
import { checkoutSessionInput, verifyInput } from "./payments.schema.js";
import { createCheckoutSession, listMyPayments, verifyPaymentBySession } from "./payments.service.js";

export const paymentsRouter = Router();
paymentsRouter.use(requireAuth, paymentLimiter);

paymentsRouter.post("/checkout-session", validate({ body: checkoutSessionInput }), async (req, res) => {
  const body = req.body as { orderId: string };
  ok(res, await createCheckoutSession((req as any).user!._id.toHexString(), body.orderId), 201);
});

paymentsRouter.post("/verify", validate({ body: verifyInput }), async (req, res) => {
  const body = req.body as { orderId: string; sessionId: string };
  const order = await verifyPaymentBySession(body.sessionId);
  if (idString(order._id) !== body.orderId) throw badRequest("Session does not belong to this order");
  ok(res, { orderId: body.orderId, paymentStatus: order.paymentStatus, status: order.status });
});

paymentsRouter.get("/mine", async (req, res) => {
  const side = req.query.side === "seller" ? "seller" : "buyer";
  ok(res, await listMyPayments((req as any).user!._id.toHexString(), side));
});

/** Raw-body Stripe webhook — mounted BEFORE express.json in app.ts. */
export async function stripeWebhookHandler(req: Request, res: Response): Promise<void> {
  const stripe = getStripe();
  const signature = req.headers["stripe-signature"];
  if (!env.STRIPE_WEBHOOK_SECRET || typeof signature !== "string") {
    res.status(400).json({ success: false, error: { code: "BAD_SIGNATURE", message: "Missing Stripe signature" } });
    return;
  }
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body as Buffer, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    logger.warn("Stripe webhook signature verification failed", err);
    res.status(400).json({ success: false, error: { code: "BAD_SIGNATURE", message: "Invalid signature" } });
    return;
  }
  try {
    if (event.type === "checkout.session.completed") {
      const sessionId = (event.data.object as { id: string }).id;
      await verifyPaymentBySession(sessionId);
    } else if (event.type === "checkout.session.expired") {
      const sessionId = (event.data.object as { id: string }).id;
      const db = await getDb();
      await collections(db).payments.updateOne(
        { stripeSessionId: sessionId, status: "pending" },
        { $set: { status: "failed" } },
      );
    }
  } catch (err) {
    logger.error("Stripe webhook handling failed", err);
    res.status(500).json({ success: false, error: { code: "WEBHOOK_ERROR", message: "Webhook processing failed" } });
    return;
  }
  res.json({ received: true });
}

