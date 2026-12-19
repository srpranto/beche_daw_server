import { z } from "zod";

export const categoryInput = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  // Empty string means "no image" (UI sends "" when nothing was uploaded).
  image: z
    .union([z.literal(""), z.string().url().max(500)])
    .default(""),
  isActive: z.boolean().default(true),
});

export type CategoryInput = z.infer<typeof categoryInput>;
