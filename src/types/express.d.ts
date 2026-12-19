import type { UserDoc } from "../db/collections.js";

declare global {
  namespace Express {
    interface Request {
      user?: UserDoc;
    }
  }
}

export {};
