import { MongoClient, type Db } from "mongodb";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";

// Cache the client promise on globalThis so Vercel warm invocations (and tsx
// watch reloads) reuse one connection instead of reconnecting per request.
const globalForMongo = globalThis as typeof globalThis & {
  __bechedawMongoClient?: Promise<MongoClient>;
};

export function getMongoClient(): Promise<MongoClient> {
  if (!globalForMongo.__bechedawMongoClient) {
    const client = new MongoClient(env.MONGODB_URI, { maxPoolSize: 10, serverSelectionTimeoutMS: 5000 });
    globalForMongo.__bechedawMongoClient = client.connect().catch((err: unknown) => {
      globalForMongo.__bechedawMongoClient = undefined;
      logger.error("MongoDB connection failed", err);
      throw err;
    });
  }
  return globalForMongo.__bechedawMongoClient;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  return client.db();
}

export async function pingDb(): Promise<boolean> {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}
