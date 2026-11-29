import { sql } from "drizzle-orm";
import { withTransaction } from "../client.ts";
import * as s from "../schema.ts";
import { buildDataset } from "./dataset.ts";
import { assertDemoNow, writeMutable } from "./write.ts";

/**
 * Restores mutable tables to their seeded state in one transaction, so a failure leaves the
 * previous state. Called by `pnpm db:reset-demo` and by the eval runner before each scenario.
 * Untouched: accounts, services, stops, invoices, KB, complaints, analytics, metrics, eval
 * results, and audit_log (append-only; the reset itself is recorded there).
 */
export async function resetDemo(
  url: string,
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  if (env.ALLOW_DB_RESET !== "1") {
    throw new Error("Refusing to reset: set ALLOW_DB_RESET=1 to allow it.");
  }
  assertDemoNow(env.DEMO_NOW);
  const { history } = buildDataset();
  await withTransaction(async (tx) => {
    // Blocks concurrent writers (chat, confirm) until the reset commits.
    await tx.execute(sql`lock table conversations, tickets in share row exclusive mode`);
    // Children first. Messages, tool calls, pending actions, events, feedback and
    // conversation-bound model runs cascade from their parent.
    await tx.delete(s.bulkBookings);
    await tx.delete(s.pendingActions);
    await tx.delete(s.tickets);
    await tx.delete(s.conversations);
    await tx.delete(s.rateLimits);
    await tx.delete(s.capabilityFlags);
    await writeMutable(tx, history);
    await tx.insert(s.auditLog).values({ actorRole: "system", action: "demo_reset" });
  }, url);
}
