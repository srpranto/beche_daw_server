import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections, type NotificationDoc } from "../../db/collections.js";
import { idString } from "../../lib/ids.js";

export interface NotifyInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  link: string;
}

export async function createNotification(input: NotifyInput): Promise<void> {
  const db = await getDb();
  await collections(db).notifications.insertOne({
    _id: new ObjectId(),
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body,
    link: input.link,
    isRead: false,
    createdAt: new Date(),
  } satisfies NotificationDoc);
}

export async function notifyUsers(userIds: string[], input: Omit<NotifyInput, "userId">): Promise<void> {
  const unique = [...new Set(userIds.filter(Boolean))];
  await Promise.all(unique.map((userId) => createNotification({ ...input, userId })));
}

export function serializeNotification(doc: NotificationDoc) {
  return {
    id: idString(doc._id),
    userId: doc.userId,
    type: doc.type,
    title: doc.title,
    body: doc.body,
    link: doc.link,
    isRead: doc.isRead,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function findNotificationOwnerIds(): Promise<string[]> {
  const db = await getDb();
  const admins = await collections(db).users.find({ role: "admin" }).project({ _id: 1 }).toArray();
  return admins.map((a) => idString(a._id));
}
