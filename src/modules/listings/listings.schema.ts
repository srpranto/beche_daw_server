import { z } from "zod";

export const CONDITIONS = ["new", "like-new", "used", "refurbished"] as const;

export const listingQuery = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(), // slug
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  condition: z
    .string()
    .transform((v) => v.split(",").map((s) => s.trim()).filter((s) => (CONDITIONS as readonly string[]).includes(s)))
    .optional(),
  location: z.string().trim().max(80).optional(),
  featured: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  sort: z.enum(["price_asc", "price_desc", "newest", "popular"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(24).default(12),
});

export type ListingQuery = z.infer<typeof listingQuery>;

const imageUrl = z.string().url().max(600).refine(
  (u) => {
    try {
      const host = new URL(u).hostname;
      return host === "i.ibb.co" || host === "ibb.co" || host === "images.unsplash.com";
    } catch {
      return false;
    }
  },
  { message: "Images must be uploaded to ImgBB (i.ibb.co / ibb.co) or Unsplash" },
);

export const listingInput = z.object({
  title: z.string().trim().min(5).max(120),
  description: z.string().trim().min(20).max(5000),
  images: z.array(imageUrl).min(1).max(5),
  price: z.number().int().min(1).max(10_000_000),
  categoryId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid category"),
  condition: z.enum(CONDITIONS),
  location: z.string().trim().min(2).max(80),
});

export type ListingInput = z.infer<typeof listingInput>;
