import { Router } from "express";
import { getDb } from "../../db/client.js";
import { collections } from "../../db/collections.js";
import { requireAuth } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { notFound } from "../../lib/app-error.js";
import { toObjectId } from "../../lib/ids.js";
import { objectIdParam, validate } from "../../middleware/validate.js";
import { serializeNotification } from "./notifications.service.js";

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get("/", async (req, res) => {
  const db = await getDb();
  const userId = (req as any).user!._id.toHexString();
  const docs = await collections(db).notifications
    .find({ userId })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray();
  const unread = docs.filter((d) => !d.isRead).length;
  ok(res, { items: docs.map(serializeNotification), unreadCount: unread });
});

notificationsRouter.patch("/read-all", async (req, res) => {
  const db = await getDb();
  await collections(db).notifications.updateMany(
    { userId: (req as any).user!._id.toHexString(), isRead: false },
    { $set: { isRead: true } },
  );
  ok(res, { readAll: true });
});

notificationsRouter.patch("/:id/read", validate({ params: objectIdParam }), async (req, res) => {
  const db = await getDb();
  const updated = await collections(db).notifications.findOneAndUpdate(
    { _id: toObjectId(req.params.id as string), userId: (req as any).user!._id.toHexString() },
    { $set: { isRead: true } },
    { returnDocument: "after" },
  );
  if (!updated) throw notFound("Notification not found");
  ok(res, serializeNotification(updated));
});

