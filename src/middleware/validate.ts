import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import { badRequest } from "../lib/app-error.js";

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Validate + strip unknown keys (mass-assignment impossible: clients can never
 * set status/role/price/paymentStatus on someone else's resource).
 * Parsed values replace req.body / req.query / req.params.
 */
export function validate(schemas: Schemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.params) req.params = schemas.params.parse(req.params) as Request["params"];
      if (schemas.query) {
        // Express 5 defines req.query as a getter — override it with the parsed value.
        const parsed = schemas.query.parse(req.query);
        Object.defineProperty(req, "query", { value: parsed, configurable: true, enumerable: true });
      }
      if (schemas.body) req.body = schemas.body.parse(req.body ?? {}) as unknown;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const objectIdParam = z.object({ id: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid id") });

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export function requireFields(body: Record<string, unknown>, fields: string[]): void {
  for (const field of fields) {
    const value = body[field];
    if (value === undefined || value === null || value === "") {
      throw badRequest(`Missing required field: ${field}`);
    }
  }
}
