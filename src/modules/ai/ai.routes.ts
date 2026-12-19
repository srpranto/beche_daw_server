import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { ok } from "../../middleware/error.js";
import { aiLimiter } from "../../middleware/rate-limit.js";
import { validate } from "../../middleware/validate.js";
import { aiChatInput } from "./ai.schema.js";
import { chat } from "./ai.service.js";

export const aiRouter = Router();
aiRouter.use(requireAuth, aiLimiter);

aiRouter.post("/chat", validate({ body: aiChatInput }), async (req, res) => {
  ok(res, await chat(req.body as never));
});
