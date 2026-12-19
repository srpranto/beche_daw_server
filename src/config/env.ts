import { z } from "zod";

// Fail-fast at boot in production; in dev we fall back to local defaults so the
// app boots against a local Mongo (see scripts/dev-db.ts) without edits.
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().min(1).default("mongodb://127.0.0.1:27017/bechedaw"),
  CLIENT_URL: z.string().url().default("http://localhost:3000"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  STRIPE_SECRET_KEY: z.string().optional().default(""),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(""),
  GEMINI_API_KEY: z.string().optional().default(""),
  RESEND_API_KEY: z.string().optional().default(""),
});

export type Env = z.infer<typeof schema>;

function parseEnv(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    const required: (keyof Env)[] = ["MONGODB_URI", "CLIENT_URL", "BETTER_AUTH_URL"];
    const missing = required.filter((k) => !env[k]);
    if (missing.length > 0) throw new Error(`Missing required env vars in production: ${missing.join(", ")}`);
    for (const k of ["STRIPE_SECRET_KEY", "GEMINI_API_KEY"] as const) {
      if (!env[k]) console.warn(`[env] ${k} is not set — dependent features will return 503.`);
    }
  }
  return env;
}

export const env: Env = parseEnv();
