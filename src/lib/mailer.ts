import { Resend } from "resend";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

let resend: Resend | null = null;

function getResend(): Resend | null {
  if (!env.RESEND_API_KEY) return null;
  resend ??= new Resend(env.RESEND_API_KEY);
  return resend;
}

const FROM = "Bechedaw <onboarding@resend.dev>";

/** Fire-and-forget email; never blocks or fails the request that triggered it. */
export function sendEmail(to: string, subject: string, html: string): void {
  const client = getResend();
  if (!client) return;
  void client.emails
    .send({ from: FROM, to, subject, html })
    .catch((err: unknown) => logger.warn("Email send failed", err));
}

export const emailTemplates = {
  paymentSuccess: (title: string, amount: number) =>
    `<p>Your payment for <strong>${title}</strong> of ৳${amount.toLocaleString("en-BD")} was successful.</p>`,
  orderPlaced: (title: string) => `<p>A new order was placed for your listing <strong>${title}</strong>.</p>`,
  listingApproved: (title: string) => `<p>Your listing <strong>${title}</strong> has been approved and is now live.</p>`,
  listingRejected: (title: string, reason?: string) =>
    `<p>Your listing <strong>${title}</strong> was rejected.${reason ? ` Reason: ${reason}` : ""}</p>`,
  applicationDecision: (approved: boolean, reason?: string) =>
    approved
      ? `<p>Your seller application was approved. You can now create listings.</p>`
      : `<p>Your seller application was rejected.${reason ? ` Reason: ${reason}` : ""}</p>`,
};
