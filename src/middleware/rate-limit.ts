import type { Request, Response } from "express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import type { UserDoc } from "../db/collections.js";

type AuthedRequest = Request & { user?: UserDoc };

export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 400,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests, slow down." } },
});

export const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 12,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  // Auth-aware key: prefer verified user id, fall back to a normalized IP key.
  keyGenerator: (req: Request, _res: Response) => (req as AuthedRequest).user?._id.toHexString() ?? ipKeyGenerator(req.ip ?? ""),
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many AI requests, try again shortly." } },
});

export const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many payment attempts, please try again later." } },
});
