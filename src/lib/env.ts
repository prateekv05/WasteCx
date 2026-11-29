import { z } from "zod";

/**
 * Environment validation. Values are parsed lazily (on first use) so that pages
 * needing no secrets, such as the landing page, still build without them.
 * Error messages name the invalid keys but never print their values.
 */

const flag = z.enum(["0", "1"]).default("0").transform((v) => v === "1");

/** DEMO_NOW must carry an explicit offset so the instant is unambiguous. */
const demoNow = z.iso.datetime({ offset: true }).optional();

const clockSchema = z.object({ DEMO_NOW: demoNow });

/** Scripts (migrate, seed, role setup) need the database URL but no API keys. */
const databaseSchema = z.object({ DATABASE_URL: z.url() });

/** 32+ chars: HS256 signing key for the demo session cookie. */
const sessionSecret = z.string().min(32);

/** Sign-in needs no API keys. */
const sessionSchema = z.object({ SESSION_SECRET: sessionSecret });

const dispatchSchema = z.object({ DISPATCH_FAIL: flag });

const serverSchema = z.object({
  DATABASE_URL: z.url(),
  EVAL_DATABASE_URL: z.url().optional(),
  ANALYTICS_DATABASE_URL: z.url().optional(),
  ANALYTICS_DB_PASSWORD: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1),
  ANTHROPIC_CHAT_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  ANTHROPIC_JUDGE_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_EMBEDDING_MODEL: z.string().min(1).default("text-embedding-3-small"),
  SESSION_SECRET: sessionSecret,
  CRON_SECRET: z.string().min(16).optional(),
  DEMO_NOW: demoNow,
  DAILY_MESSAGE_CAP: z.coerce.number().int().positive().default(200),
  DISPATCH_FAIL: flag,
  ALLOW_DB_RESET: flag,
});

export type ServerEnv = z.infer<typeof serverSchema>;
export type ClockEnv = z.infer<typeof clockSchema>;
export type DatabaseEnv = z.infer<typeof databaseSchema>;
export type SessionEnv = z.infer<typeof sessionSchema>;
export type DispatchEnv = z.infer<typeof dispatchSchema>;

type Source = Record<string, string | undefined>;

/** Empty strings (as left by a copied .env.example) count as unset. */
function withoutEmpty(source: Source): Source {
  return Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v !== ""),
  );
}

function parse<T extends z.ZodType>(schema: T, source: Source): z.infer<T> {
  const result = schema.safeParse(withoutEmpty(source));
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((i) => i.path.join(".")))];
    throw new Error(`Invalid or missing environment variables: ${keys.join(", ")}`);
  }
  return result.data;
}

export function parseServerEnv(source: Source): ServerEnv {
  return parse(serverSchema, source);
}

export function parseClockEnv(source: Source): ClockEnv {
  return parse(clockSchema, source);
}

export function parseDatabaseEnv(source: Source): DatabaseEnv {
  return parse(databaseSchema, source);
}

export function parseSessionEnv(source: Source): SessionEnv {
  return parse(sessionSchema, source);
}

export function parseDispatchEnv(source: Source): DispatchEnv {
  return parse(dispatchSchema, source);
}

let cachedServerEnv: ServerEnv | undefined;

/** Full server configuration. Throws on first call if anything required is missing. */
export function getServerEnv(): ServerEnv {
  cachedServerEnv ??= parseServerEnv(process.env);
  return cachedServerEnv;
}
