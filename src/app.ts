import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { ensureIndexes } from "./db/indexes.js";
import { getDb, pingDb } from "./db/client.js";
import { errorHandler, notFoundHandler, ok } from "./middleware/error.js";
import { globalLimiter } from "./middleware/rate-limit.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { aiRouter } from "./modules/ai/ai.routes.js";
import { analyticsRouter } from "./modules/analytics/analytics.routes.js";
import { categoriesRouter } from "./modules/categories/categories.routes.js";
import { listingsRouter, sellerListingsRouter } from "./modules/listings/listings.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { ordersRouter, sellerSalesRouter } from "./modules/orders/orders.routes.js";
import { paymentsRouter, stripeWebhookHandler } from "./modules/payments/payments.routes.js";
import { listTestimonials } from "./modules/reviews/reviews.service.js";
import { reviewsRouter } from "./modules/reviews/reviews.routes.js";
import { sellerApplicationsRouter } from "./modules/seller-applications/seller-applications.routes.js";
import { wishlistRouter } from "./modules/wishlist/wishlist.routes.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(helmet());
  app.use(
    cors({
      origin: [env.CLIENT_URL, "http://localhost:3000"],
      credentials: false, // Bearer tokens only - no cross-domain cookies.
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );
  app.use(globalLimiter);

  // Raw body for Stripe webhook MUST be mounted before express.json().
  app.post("/api/payments/webhook", express.raw({ type: "application/json" }), stripeWebhookHandler);

  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    ok(res, { name: "Bechedaw API", status: "running" });
  });

  app.get("/api/health", async (_req, res) => {
    const dbUp = await pingDb();
    if (dbUp) {
      const db = await getDb();
      await ensureIndexes(db).catch(() => undefined);
    }
    ok(res, { ok: dbUp, db: dbUp ? "up" : "down" });
  });

  app.use("/api/categories", categoriesRouter);
  app.use("/api/listings", listingsRouter);
  app.use("/api/seller/listings", sellerListingsRouter);
  app.use("/api/seller/sales", sellerSalesRouter);
  app.use("/api/seller-applications", sellerApplicationsRouter);
  app.use("/api/wishlist", wishlistRouter);
  app.use("/api/orders", ordersRouter);
  app.use("/api/payments", paymentsRouter);
  app.use("/api/reviews", reviewsRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/ai", aiRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api", analyticsRouter);

  app.get("/api/testimonials", async (_req, res) => {
    ok(res, await listTestimonials());
  });

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

export const app = createApp();
export default app;
