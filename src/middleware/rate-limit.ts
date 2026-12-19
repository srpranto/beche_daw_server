import { ipKeyGenerator, rateLimit } from "express-rate-limit";

export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests, please try again later" } },
});

/** Per-user AI limiter (keyed by user id when authenticated, else IP). */
export const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?._id.toHexString() ?? ipKeyGenerator(req.ip ?? "anonymous"),
  message: { success: false, error: { code: "RATE_LIMITED", message: "AI request limit reached (30/hour). Please try again later." } },
});

export const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many payment attempts, please try again later." } },
});
