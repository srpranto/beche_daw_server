// Local dev database: an in-memory mongod on 127.0.0.1:27017 so client +
// server can share one Mongo without Atlas. Start once (`npm run db:start`),
// leave running, then run seed from the client repo. Production uses Atlas.
import { MongoMemoryServer } from "mongodb-memory-server";

const mongod = await MongoMemoryServer.create({
  instance: { port: 27017, dbName: "bechedaw", ip: "127.0.0.1" },
});
console.log(`[dev-db] mongod listening at ${mongod.getUri()} (Ctrl+C to stop)`);
process.on("SIGINT", async () => {
  await mongod.stop();
  process.exit(0);
});
await new Promise(() => undefined);
