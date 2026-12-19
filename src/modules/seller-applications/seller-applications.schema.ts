import { z } from "zod";

export const sellerApplicationInput = z.object({
  businessName: z.string().trim().min(2).max(120),
  businessDescription: z.string().trim().min(10).max(2000),
  nidOrDocument: z.string().url().max(600).optional(),
});

export type SellerApplicationInput = z.infer<typeof sellerApplicationInput>;

export const rejectInput = z.object({ reason: z.string().trim().min(1).max(500) });
