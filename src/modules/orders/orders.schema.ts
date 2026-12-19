import { z } from "zod";

export const shippingAddress = z.object({
  fullName: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(6).max(30),
  line1: z.string().trim().min(3).max(200),
  city: z.string().trim().min(2).max(60),
  postalCode: z.string().trim().min(3).max(12),
});

export const createOrderInput = z.object({
  listingId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid listing id"),
  shippingAddress,
});

export type CreateOrderInput = z.infer<typeof createOrderInput>;

export const refundRequestInput = z.object({
  reason: z.string().trim().min(3).max(500),
});
