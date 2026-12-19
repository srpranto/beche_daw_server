import { Router } from "express";
import { requireAuth, requireApprovedSeller, requireRole } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { adminAnalytics, buyerAnalytics, publicStats, sellerAnalytics } from "./analytics.service.js";

export const analyticsRouter = Router();

analyticsRouter.get("/stats/public", async (_req, res) => {
  ok(res, await publicStats());
});

analyticsRouter.get("/user/analytics", requireAuth, async (req, res) => {
  ok(res, await buyerAnalytics((req as any).user!._id.toHexString()));
});

analyticsRouter.get("/seller/analytics", requireAuth, requireApprovedSeller, async (req, res) => {
  ok(res, await sellerAnalytics((req as any).user!._id.toHexString()));
});

analyticsRouter.get("/admin/analytics", requireAuth, requireRole("admin"), async (_req, res) => {
  ok(res, await adminAnalytics());
});

