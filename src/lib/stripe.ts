import Stripe from "stripe";
import { env } from "../config/env.js";
import { serviceUnavailable } from "./app-error.js";

let client: Stripe | null = null;

export function getStripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) throw serviceUnavailable("Payments are not configured (missing STRIPE_SECRET_KEY)");
  client ??= new Stripe(env.STRIPE_SECRET_KEY, { apiVersion: "2025-02-24.acacia" as Stripe.LatestApiVersion });
  return client;
}

export const isStripeConfigured = (): boolean => Boolean(env.STRIPE_SECRET_KEY);
