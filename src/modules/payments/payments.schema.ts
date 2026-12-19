import { z } from "zod";

export const checkoutSessionInput = z.object({
  orderId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid order id"),
});

export const verifyInput = z.object({
  orderId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid order id"),
  sessionId: z.string().min(1).max(200),
});
