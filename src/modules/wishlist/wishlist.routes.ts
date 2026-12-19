import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { z } from "zod";
import { validate } from "../../middleware/validate.js";
import { getWishlist, toggleWishlist } from "./wishlist.service.js";

export const wishlistRouter = Router();
wishlistRouter.use(requireAuth);

wishlistRouter.get("/", async (req, res) => {
  ok(res, await getWishlist((req as any).user!._id.toHexString()));
});

const listingIdParam = z.object({ listingId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid listing id") });

wishlistRouter.post("/:listingId/toggle", validate({ params: listingIdParam }), async (req, res) => {
  ok(res, await toggleWishlist((req as any).user!._id.toHexString(), req.params.listingId as string));
});

