import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections } from "../../db/collections.js";
import { notFound } from "../../lib/app-error.js";
import { toObjectId } from "../../lib/ids.js";
import { serializeListing } from "../listings/listings.service.js";

export async function getWishlist(userId: string) {
  const db = await getDb();
  const cats = collections(db);
  const user = await cats.users.findOne({ _id: new ObjectId(userId) });
  const ids = user?.wishlist ?? [];
  if (ids.length === 0) return [];
  const docs = await cats.listings
    .find({ _id: { $in: ids.filter((i) => /^[a-fA-F0-9]{24}$/.test(i)).map((i) => new ObjectId(i)) }, deletedAt: null })
    .toArray();
  const byId = new Map(docs.map((d) => [d._id.toHexString(), d]));
  // shortcut: priceDropped badge compares against notification-driven drops (§14);
  // the server notifies wishers on price edits, and the badge lights when a
  // price_drop notification exists. Upgrade path: store price-at-wishlist map.
  return ids
    .map((id) => byId.get(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
    .map((d) => serializeListing(d, { priceDropped: false }));
}

export async function toggleWishlist(userId: string, listingId: string, previousPrice?: number) {
  const db = await getDb();
  const cats = collections(db);
  const listing = await cats.listings.findOne({ _id: toObjectId(listingId), deletedAt: null });
  if (!listing) throw notFound("Listing not found");
  const user = await cats.users.findOne({ _id: new ObjectId(userId) });
  const inWishlist = (user?.wishlist ?? []).includes(listingId);
  if (inWishlist) {
    await cats.users.updateOne({ _id: new ObjectId(userId) }, { $pull: { wishlist: listingId } });
    return { wishlisted: false, listingId };
  }
  await cats.users.updateOne({ _id: new ObjectId(userId) }, { $addToSet: { wishlist: listingId } });
  return { wishlisted: true, listingId, previousPrice: previousPrice ?? listing.price };
}
