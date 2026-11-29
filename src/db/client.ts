import { neon, Pool } from "@neondatabase/serverless";
import { drizzle as drizzleHttp, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzleWs, type NeonDatabase } from "drizzle-orm/neon-serverless";
import { parseDatabaseEnv } from "../lib/env.ts";
import * as schema from "./schema.ts";

/**
 * Two Neon drivers (docs/ARCHITECTURE.md):
 * - HTTP (`neon()`): one round trip per query, no connection to keep alive. Used for reads
 *   and single-statement writes. It cannot run interactive transactions.
 * - WebSocket (`Pool`): a real Postgres session, so `BEGIN ... COMMIT` with logic in between
 *   works. Used by the confirm flow, the seed and the demo reset.
 *
 * Node 22+ ships a global WebSocket, so the Pool needs no `ws` package.
 * The URL is a parameter so the eval runner can point at EVAL_DATABASE_URL.
 */

export type Schema = typeof schema;
export type HttpDb = NeonHttpDatabase<Schema>;
export type TxDb = NeonDatabase<Schema>;
/** The handle a transaction callback receives. */
export type Tx = Parameters<Parameters<TxDb["transaction"]>[0]>[0];

function defaultUrl(): string {
  return parseDatabaseEnv(process.env).DATABASE_URL;
}

const httpClients = new Map<string, HttpDb>();

/** Shared HTTP client per URL; safe to reuse across requests because it holds no socket. */
export function getDb(url: string = defaultUrl()): HttpDb {
  let db = httpClients.get(url);
  if (!db) {
    db = drizzleHttp({ client: neon(url), schema });
    httpClients.set(url, db);
  }
  return db;
}

/**
 * Runs `fn` in one transaction on a short-lived Pool, then closes it.
 * Neon's guidance for serverless: open, use and close the Pool within one request,
 * because a socket left open across invocations can be frozen mid-use.
 */
export async function withTransaction<T>(
  fn: (tx: Tx) => Promise<T>,
  url: string = defaultUrl(),
): Promise<T> {
  const pool = new Pool({ connectionString: url });
  try {
    const db = drizzleWs({ client: pool, schema });
    return await db.transaction(fn);
  } finally {
    await pool.end();
  }
}
