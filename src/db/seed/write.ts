import type { PgTable } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { withTransaction, type Tx } from "../client.ts";
import * as s from "../schema.ts";
import { buildDataset } from "./dataset.ts";
import { CAPABILITY_FLAGS, type History } from "./history.ts";
import { DISTRICTS, HOLIDAYS, ROUTES, SEED_NOW, SERVICE_ALERTS } from "./reference.ts";

// Postgres allows 65,535 bind parameters per statement; our widest table has 15 columns.
const CHUNK = 1000;

async function insertAll<T extends PgTable>(tx: Tx, table: T, rows: T["$inferInsert"][]) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    await tx.insert(table).values(rows.slice(i, i + CHUNK));
  }
}

/** The rows the demo reset restores. Shared with resetDemo so the two cannot drift. */
export async function writeMutable(tx: Tx, history: History): Promise<void> {
  await insertAll(tx, s.capabilityFlags, CAPABILITY_FLAGS);
  await insertAll(tx, s.conversations, history.conversations);
  await insertAll(tx, s.messages, history.messages);
  await insertAll(tx, s.tickets, history.tickets);
  await insertAll(tx, s.ticketEvents, history.ticketEvents);
  await insertAll(tx, s.feedback, history.feedback);
  // Next generated ref continues after the history.
  await tx.execute(sql`select setval('ticket_ref_seq', ${history.tickets.length}, true)`);
}

/** Data is written relative to SEED_NOW; any other demo moment would contradict it. */
export function assertDemoNow(demoNow: string | undefined): void {
  if (!demoNow || new Date(demoNow).getTime() !== new Date(SEED_NOW).getTime()) {
    throw new Error(`DEMO_NOW must be ${SEED_NOW} to match the seed data.`);
  }
}

/** Fills an empty, migrated database. Refuses if already seeded; never deletes. */
export async function seedDatabase(url: string): Promise<Record<string, number>> {
  const { personas, background, history } = buildDataset();
  const bundles = [...personas, ...background];
  const rows = {
    accounts: bundles.map((b) => b.account),
    services: bundles.flatMap((b) => b.services),
    stops: bundles.flatMap((b) => b.stops),
    invoices: bundles.flatMap((b) => b.invoices),
    invoiceLines: bundles.flatMap((b) => b.invoiceLines),
  };
  await withTransaction(async (tx) => {
    const existing = await tx.select({ code: s.districts.code }).from(s.districts).limit(1);
    if (existing.length > 0) {
      throw new Error("Database is already seeded. Use pnpm db:reset-demo to restore demo state.");
    }
    await insertAll(tx, s.districts, DISTRICTS);
    await insertAll(tx, s.routes, ROUTES);
    await insertAll(tx, s.holidays, HOLIDAYS);
    await insertAll(tx, s.serviceAlerts, SERVICE_ALERTS);
    await insertAll(tx, s.accounts, rows.accounts);
    await insertAll(tx, s.services, rows.services);
    await insertAll(tx, s.collectionStops, rows.stops);
    await insertAll(tx, s.invoices, rows.invoices);
    await insertAll(tx, s.invoiceLines, rows.invoiceLines);
    await writeMutable(tx, history);
  }, url);
  return {
    ...Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length])),
    ...Object.fromEntries(Object.entries(history).map(([k, v]) => [k, v.length])),
  };
}
