import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections, type CategoryDoc } from "../../db/collections.js";
import { conflict, notFound } from "../../lib/app-error.js";
import { idString, slugify, toObjectId } from "../../lib/ids.js";
import type { CategoryInput } from "./categories.schema.js";

export function serializeCategory(doc: CategoryDoc, listingCount = 0) {
  return {
    id: idString(doc._id),
    name: doc.name,
    slug: doc.slug,
    description: doc.description,
    image: doc.image,
    isActive: doc.isActive,
    listingCount,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function listPublicCategories() {
  const db = await getDb();
  const cats = collections(db);
  const [categories, counts] = await Promise.all([
    cats.categories.find({ isActive: true }).sort({ name: 1 }).toArray(),
    cats.listings
      .aggregate<{ _id: string; count: number }>([
        { $match: { status: { $in: ["approved", "active"] }, deletedAt: null } },
        { $group: { _id: "$categoryId", count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);
  const countById = new Map(counts.map((c) => [c._id, c.count]));
  return categories.map((c) => serializeCategory(c, countById.get(idString(c._id)) ?? 0));
}

export async function listAdminCategories() {
  const db = await getDb();
  return collections(db).categories.find({}).sort({ name: 1 }).toArray();
}

export async function createCategory(input: CategoryInput) {
  const db = await getDb();
  const cats = collections(db).categories;
  const slug = slugify(input.name);
  const existing = await cats.findOne({ slug });
  if (existing) throw conflict("DUPLICATE_SLUG", "A category with this name already exists");
  const doc: CategoryDoc = {
    _id: new ObjectId(),
    name: input.name,
    slug,
    description: input.description,
    image: input.image,
    isActive: input.isActive,
    createdAt: new Date(),
  };
  await cats.insertOne(doc);
  return serializeCategory(doc);
}

export async function updateCategory(id: string, input: Partial<CategoryInput>) {
  const db = await getDb();
  const cats = collections(db).categories;
  const current = await cats.findOne({ _id: toObjectId(id) });
  if (!current) throw notFound("Category not found");
  const patch: Partial<CategoryDoc> = { ...input };
  if (input.name) patch.slug = slugify(input.name);
  if (patch.slug && patch.slug !== current.slug) {
    const clash = await cats.findOne({ slug: patch.slug });
    if (clash) throw conflict("DUPLICATE_SLUG", "A category with this slug already exists");
  }
  const res = await cats.findOneAndUpdate(
    { _id: toObjectId(id) },
    { $set: patch },
    { returnDocument: "after" },
  );
  if (!res) throw notFound("Category not found");
  return serializeCategory(res);
}

export async function deleteCategory(id: string): Promise<void> {
  const db = await getDb();
  const cats = collections(db);
  const current = await cats.categories.findOne({ _id: toObjectId(id) });
  if (!current) throw notFound("Category not found");
  const referencing = await cats.listings.countDocuments({
    categoryId: idString(current._id),
    deletedAt: null,
  });
  if (referencing > 0) throw conflict("CATEGORY_IN_USE", "Category has listings and cannot be deleted");
  await cats.categories.deleteOne({ _id: current._id });
}
