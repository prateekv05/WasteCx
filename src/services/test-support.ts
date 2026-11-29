/**
 * Shared setup for the database tests (`pnpm test:db`). They run against the eval branch only,
 * and only with ALLOW_DB_RESET=1, because each file resets its demo data.
 */
import { neon } from "@neondatabase/serverless";
import { getDb } from "../db/client.ts";
import { conversations } from "../db/schema.ts";
import { SEED_NOW } from "../db/seed/reference.ts";
import { createClock } from "../lib/clock.ts";
import type { CustomerSession } from "../lib/session.ts";
import type { ServiceDeps } from "./context.ts";
import { dispatchPortFromEnv } from "./dispatch.ts";
import { resolveSession } from "./session.ts";

export function testUrl(): string {
  const url = process.env.EVAL_DATABASE_URL ?? "";
  if (!url || url === process.env.DATABASE_URL) {
    throw new Error("test:db needs EVAL_DATABASE_URL, different from DATABASE_URL.");
  }
  if (process.env.ALLOW_DB_RESET !== "1") {
    throw new Error("test:db resets the eval branch: run with ALLOW_DB_RESET=1.");
  }
  return url;
}

export function testDeps(
  options: { businessNow?: string; systemNow?: () => Date; dispatchFail?: boolean } = {},
): ServiceDeps {
  const databaseUrl = testUrl();
  const clock = createClock({ demoNow: options.businessNow ?? SEED_NOW });
  return {
    databaseUrl,
    dispatch: dispatchPortFromEnv(databaseUrl, { DISPATCH_FAIL: options.dispatchFail ? "1" : "0" }),
    clock: { businessNow: clock.businessNow, systemNow: options.systemNow ?? clock.systemNow },
  };
}

export async function customer(accountNo: string): Promise<CustomerSession> {
  const session = await resolveSession({ role: "customer", accountNo }, testUrl());
  if (session?.role !== "customer") throw new Error(`Not a demo persona: ${accountNo}`);
  return session;
}

/** Stands in for the chat endpoint (prompt 05), which will create conversations. */
export async function openConversation(session: CustomerSession): Promise<string> {
  const [row] = await getDb(testUrl())
    .insert(conversations)
    .values({ accountId: session.accountId })
    .returning({ id: conversations.id });
  return row!.id;
}

export async function counts(): Promise<{
  pendingActions: number;
  tickets: number;
  ticketEvents: number;
}> {
  const sql = neon(testUrl());
  const [row] = await sql`select
    (select count(*)::int from pending_actions) as pending_actions,
    (select count(*)::int from tickets) as tickets,
    (select count(*)::int from ticket_events) as ticket_events`;
  return {
    pendingActions: row!.pending_actions as number,
    tickets: row!.tickets as number,
    ticketEvents: row!.ticket_events as number,
  };
}
