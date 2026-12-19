import PDFDocument from "pdfkit";
import type { OrderDoc, PaymentDoc } from "../db/collections.js";
import { idString } from "./ids.js";

const bdt = (amount: number): string =>
  new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 0 }).format(amount);

/** Streams a pdfkit invoice for a paid order (owner/admin only, enforced by caller). */
export function receiptPdf(order: OrderDoc, payment: PaymentDoc | null): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: "A4", margin: 48 });
  doc.fontSize(22).fillColor("#0F766E").text("Bechedaw", { continued: true }).fillColor("#F59E0B").text(".com");
  doc.moveDown().fontSize(11).fillColor("#57534E").text("Marketplace receipt — বেচে দাও (sell it)");
  doc.moveDown(2);
  doc.fontSize(16).fillColor("#1C1917").text("Payment Receipt");
  doc.moveDown();
  doc.fontSize(11).fillColor("#1C1917");
  const row = (label: string, value: string) => {
    doc.text(label, { continued: true, width: 160 }).text(value);
  };
  row("Order ID: ", idString(order._id));
  if (payment) row("Transaction ID: ", payment.transactionId);
  row("Item: ", order.listingSnapshot.title);
  row("Condition: ", order.listingSnapshot.condition);
  row("Amount paid: ", bdt(order.amount));
  row("Payment status: ", order.paymentStatus);
  row("Order status: ", order.status);
  row("Date: ", order.createdAt.toISOString().slice(0, 10));
  doc.moveDown(2).fontSize(10).fillColor("#57534E").text("Thank you for shopping on Bechedaw. Delivery is free.");
  return doc;
}
