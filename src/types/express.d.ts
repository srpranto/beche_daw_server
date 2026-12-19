import type { UserDoc } from "../db/collections.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: UserDoc;
  }
}
