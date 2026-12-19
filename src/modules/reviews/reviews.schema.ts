import { z } from "zod";

export const reviewInput = z.object({
  orderId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid order id"),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(1).max(1000),
});

export type ReviewInput = z.infer<typeof reviewInput>;
