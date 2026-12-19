import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { validate } from "../../middleware/validate.js";
import { reviewInput } from "./reviews.schema.js";
import { createReview, listMyReviews } from "./reviews.service.js";

export const reviewsRouter = Router();
reviewsRouter.use(requireAuth);

reviewsRouter.post("/", validate({ body: reviewInput }), async (req, res) => {
  ok(res, await createReview((req as any).user!._id.toHexString(), req.body as never), 201);
});

reviewsRouter.get("/mine", async (req, res) => {
  ok(res, await listMyReviews((req as any).user!._id.toHexString()));
});

