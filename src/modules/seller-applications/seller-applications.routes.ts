import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { validate } from "../../middleware/validate.js";
import { sellerApplicationInput } from "./seller-applications.schema.js";
import { getMyApplication, submitApplication, assertCanApply } from "./seller-applications.service.js";

export const sellerApplicationsRouter = Router();
sellerApplicationsRouter.use(requireAuth);

sellerApplicationsRouter.post("/", validate({ body: sellerApplicationInput }), async (req, res) => {
  assertCanApply((req as any).user!.role, (req as any).user!.sellerStatus);
  ok(res, await submitApplication((req as any).user!._id.toHexString(), req.body as never), 201);
});

sellerApplicationsRouter.get("/me", async (req, res) => {
  ok(res, await getMyApplication((req as any).user!._id.toHexString()));
});

