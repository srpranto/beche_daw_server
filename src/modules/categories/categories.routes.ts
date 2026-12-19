import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { objectIdParam, validate } from "../../middleware/validate.js";
import { categoryInput } from "./categories.schema.js";
import {
  createCategory,
  deleteCategory,
  listAdminCategories,
  listPublicCategories,
  serializeCategory,
  updateCategory,
} from "./categories.service.js";

export const categoriesRouter = Router();

categoriesRouter.get("/", async (_req, res) => {
  ok(res, await listPublicCategories());
});

export const adminCategoriesRouter = Router();
adminCategoriesRouter.use(requireAuth, requireRole("admin"));

adminCategoriesRouter.get("/", async (_req, res) => {
  const docs = await listAdminCategories();
  ok(res, docs.map((d) => serializeCategory(d)));
});

adminCategoriesRouter.post("/", validate({ body: categoryInput }), async (req, res) => {
  ok(res, await createCategory(req.body as never), 201);
});

adminCategoriesRouter.patch("/:id", validate({ params: objectIdParam, body: categoryInput.partial() }), async (req, res) => {
  ok(res, await updateCategory(req.params.id as string, req.body as never));
});

adminCategoriesRouter.delete("/:id", validate({ params: objectIdParam }), async (req, res) => {
  await deleteCategory(req.params.id as string);
  ok(res, { deleted: true });
});
