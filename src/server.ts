import { app } from "./app.js";
import { env } from "./config/env.js";
import { getDb } from "./db/client.js";
import { ensureIndexes } from "./db/indexes.js";
import { logger } from "./lib/logger.js";

const port = env.PORT;

app.listen(port, async () => {
  logger.info(`Bechedaw API listening on http://localhost:${port}`);
  try {
    const db = await getDb();
    await ensureIndexes(db);
  } catch (err) {
    logger.error("MongoDB unavailable at boot — API will retry on first request. Start a DB (npm run db:start) or set MONGODB_URI.", err);
  }
});
