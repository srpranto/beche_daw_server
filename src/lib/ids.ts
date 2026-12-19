import { ObjectId } from "mongodb";

export const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

export const isObjectId = (value: string): boolean => OBJECT_ID_RE.test(value);

export function toObjectId(value: string): ObjectId {
  if (!isObjectId(value)) throw new Error(`Invalid ObjectId: ${value}`);
  return new ObjectId(value);
}

/** Escape user input before embedding it in a regex (no ReDoS / injection). */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const newTransactionId = (): string => `TXN-${crypto.randomUUID()}`;

export const idString = (value: unknown): string =>
  value instanceof ObjectId ? value.toHexString() : String(value ?? "");
