import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { env } from "../config/env.js";
import { getDb } from "../db/client.js";
import { collections, type Role, type UserDoc } from "../db/collections.js";
import { forbidden, unauthorized } from "../lib/app-error.js";
import { isObjectId } from "../lib/ids.js";

type AuthedRequest = Request & { user?: UserDoc };

// BetterAuth's JWT plugin exposes /api/auth/jwks; keys are cached by jose and
// refetched automatically when an unknown kid appears.
const JWKS = createRemoteJWKSet(new URL(`${env.BETTER_AUTH_URL}/api/auth/jwks`));

export async function findUserById(userId: string): Promise<UserDoc | null> {
  const db = await getDb();
  const users = collections(db).users;
  if (isObjectId(userId)) {
    return users.findOne({ _id: new ObjectId(userId) });
  }
  return users.findOne({ email: userId } as never) ?? users.findOne({ id: userId } as never);
}

/** Verify Bearer JWT via remote JWKS, then load the FRESH user doc (JWT = identity only). */
export async function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
    if (!token) throw unauthorized("Missing bearer token");
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: env.BETTER_AUTH_URL,
      audience: env.BETTER_AUTH_URL,
    });
    const subject = typeof payload.sub === "string" ? payload.sub : typeof payload.id === "string" ? payload.id : "";
    if (!subject) throw unauthorized("Invalid token subject");
    const user = await findUserById(subject);
    if (!user) throw unauthorized("User no longer exists");
    if (user.isBanned) throw forbidden("ACCOUNT_BANNED", "This account has been banned");
    (req as any).user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: Role[]) {
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    if (!(req as any).user) return next(unauthorized());
    if (!roles.includes((req as any).user.role)) return next(forbidden("FORBIDDEN_ROLE", "You do not have access to this resource"));
    next();
  };
}

export function requireApprovedSeller(req: AuthedRequest, _res: Response, next: NextFunction): void {
  if (!(req as any).user) return next(unauthorized());
  if ((req as any).user.role !== "seller" || (req as any).user.sellerStatus !== "approved") {
    return next(forbidden("SELLER_NOT_APPROVED", "Seller account is not approved"));
  }
  next();
}

