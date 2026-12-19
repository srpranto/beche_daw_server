import { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";
import { collections, type SellerApplicationDoc } from "../../db/collections.js";
import { conflict, forbidden, notFound } from "../../lib/app-error.js";
import { idString, toObjectId } from "../../lib/ids.js";
import { emailTemplates, sendEmail } from "../../lib/mailer.js";
import { createNotification } from "../notifications/notifications.service.js";
import type { SellerApplicationInput } from "./seller-applications.schema.js";

export function serializeApplication(doc: SellerApplicationDoc) {
  return {
    id: idString(doc._id),
    userId: doc.userId,
    businessName: doc.businessName,
    businessDescription: doc.businessDescription,
    nidOrDocument: doc.nidOrDocument,
    status: doc.status,
    rejectionReason: doc.rejectionReason ?? null,
    reviewedBy: doc.reviewedBy ?? null,
    reviewedAt: doc.reviewedAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function submitApplication(userId: string, input: SellerApplicationInput) {
  const db = await getDb();
  const cats = collections(db);
  const user = await cats.users.findOne({ _id: new ObjectId(userId) });
  if (!user) throw notFound("User not found");
  if (user.role === "seller" && user.sellerStatus === "approved") {
    throw conflict("ALREADY_SELLER", "You are already an approved seller");
  }
  const pending = await cats.sellerApplications.findOne({ userId, status: "pending" });
  if (pending) throw conflict("APPLICATION_PENDING", "You already have a pending seller application");

  const doc: SellerApplicationDoc = {
    _id: new ObjectId(),
    userId,
    businessName: input.businessName,
    businessDescription: input.businessDescription,
    nidOrDocument: input.nidOrDocument ?? "",
    status: "pending",
    createdAt: new Date(),
  };
  await cats.sellerApplications.insertOne(doc);

  await cats.users.updateOne(
    { _id: new ObjectId(userId) },
    { $set: { sellerStatus: "pending", businessName: input.businessName, businessDescription: input.businessDescription } },
  );
  return serializeApplication(doc);
}

export async function getMyApplication(userId: string) {
  const db = await getDb();
  const doc = await collections(db).sellerApplications
    .find({ userId })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
  return doc ? serializeApplication(doc) : null;
}

export async function listApplications(status?: string) {
  const db = await getDb();
  const filter = status ? { status: status as SellerApplicationDoc["status"] } : {};
  const docs = await collections(db).sellerApplications.find(filter).sort({ createdAt: -1 }).toArray();
  const cats = collections(db);
  return Promise.all(
    docs.map(async (d) => {
      const user = await cats.users.findOne({ _id: new ObjectId(d.userId) }).catch(() => null);
      return {
        ...serializeApplication(d),
        applicant: user
          ? { id: idString(user._id), name: user.name, email: user.email, image: user.image ?? null, phone: user.phone ?? null }
          : null,
      };
    }),
  );
}

export async function reviewApplication(
  adminId: string,
  applicationId: string,
  decision: "approved" | "rejected",
  reason?: string,
) {
  const db = await getDb();
  const cats = collections(db);
  const app = await cats.sellerApplications.findOne({ _id: toObjectId(applicationId) });
  if (!app) throw notFound("Application not found");
  if (app.status !== "pending") throw conflict("ALREADY_REVIEWED", "This application has already been reviewed");

  const reviewedAt = new Date();
  await cats.sellerApplications.updateOne(
    { _id: app._id },
    {
      $set: {
        status: decision,
        reviewedBy: adminId,
        reviewedAt,
        ...(decision === "rejected" ? { rejectionReason: reason ?? "" } : { rejectionReason: undefined }),
      },
    },
  );

  if (decision === "approved") {
    await cats.users.updateOne(
      { _id: new ObjectId(app.userId) },
      { $set: { role: "seller", sellerStatus: "approved", rejectedReason: undefined } },
    );
  } else {
    await cats.users.updateOne(
      { _id: new ObjectId(app.userId) },
      { $set: { sellerStatus: "rejected", rejectedReason: reason ?? "" } },
    );
  }

  await createNotification({
    userId: app.userId,
    type: decision === "approved" ? "application_approved" : "application_rejected",
    title: decision === "approved" ? "Seller application approved" : "Seller application rejected",
    body:
      decision === "approved"
        ? "You are now an approved seller on Bechedaw. Start creating listings!"
        : `Your seller application was rejected.${reason ? ` Reason: ${reason}` : ""}`,
    link: decision === "approved" ? "/dashboard/seller" : "/dashboard/user/become-seller",
  });

  const user = await cats.users.findOne({ _id: new ObjectId(app.userId) });
  if (user?.email) {
    sendEmail(user.email, decision === "approved" ? "Seller application approved" : "Seller application rejected", emailTemplates.applicationDecision(decision === "approved", reason));
  }
  return { ...serializeApplication(app), status: decision };
}

export function assertCanApply(role: string, sellerStatus: string | null): void {
  if (role === "admin") throw forbidden("FORBIDDEN_ROLE", "Admins cannot apply to become sellers");
  if (sellerStatus === "approved") throw conflict("ALREADY_SELLER", "You are already an approved seller");
}
