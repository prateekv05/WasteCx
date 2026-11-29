import { neon } from "@neondatabase/serverless";
import { beforeAll, describe, expect, it } from "vitest";
import { buildDataset } from "./dataset";
import { resetDemo } from "./reset";
import { seedDatabase } from "./write";

/** Runs against the eval branch only, and only with ALLOW_DB_RESET=1, because it resets it. */
const url = process.env.EVAL_DATABASE_URL ?? "";
if (!url || url === process.env.DATABASE_URL) {
  throw new Error("test:db needs EVAL_DATABASE_URL, different from DATABASE_URL.");
}
if (process.env.ALLOW_DB_RESET !== "1") {
  throw new Error("test:db resets the eval branch: run with ALLOW_DB_RESET=1.");
}

const sql = neon(url);
const data = buildDataset();

const PRESERVED = ["accounts", "services", "collection_stops", "invoices", "invoice_lines",
  "districts", "routes", "holidays", "service_alerts"];
const RESTORED = ["conversations", "messages", "tickets", "ticket_events", "feedback", "capability_flags"];

/** One hash per table over every row, so any changed, added or lost row is detected. */
async function fingerprint(tables: string[]) {
  const out: Record<string, unknown> = {};
  for (const t of tables) {
    const [row] = await sql.query(
      `select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from "${t}" x`,
    );
    out[t] = row;
  }
  return out;
}

beforeAll(() => resetDemo(url));

describe("seeded database", () => {
  it("holds every persona stop exactly as generated", async () => {
    for (const p of data.personas) {
      const rows = await sql.query(
        `select service_kind, service_date::text, status, driver_note, new_date::text, eta, completed_at
           from collection_stops where account_id = $1 order by service_kind::text, service_date`,
        [p.account.id],
      );
      const expected = p.stops
        .map((s) => ({
          service_kind: s.serviceKind, service_date: s.serviceDate, status: s.status,
          driver_note: s.driverNote ?? null, new_date: s.newDate ?? null,
          eta: s.eta ?? null, completed_at: s.completedAt ?? null,
        }))
        .sort((a, b) =>
          `${a.service_kind}${a.service_date}`.localeCompare(`${b.service_kind}${b.service_date}`));
      expect(rows).toEqual(expected);
    }
  });

  it("refuses to seed twice", async () => {
    await expect(seedDatabase(url)).rejects.toThrow("already seeded");
  });
});

describe("resetDemo", () => {
  it("restores changed rows, removes added ones, preserves the rest", async () => {
    const restored = await fingerprint(RESTORED);
    const preserved = await fingerprint(PRESERVED);
    const [audit] = await sql`select count(*)::int as n from audit_log`;
    const personaId = data.personas[3]!.account.id;

    // Simulate a demo session: chat, ticket, booking, staff edits, switch-off, rate limit.
    const [conv] = await sql`insert into conversations (account_id) values (${personaId}) returning id`;
    const [msg] = await sql`insert into messages (conversation_id, role, content)
      values (${conv!.id}, 'user', 'hi') returning id`;
    const [run] = await sql`insert into model_runs (conversation_id, model, prompt_version)
      values (${conv!.id}, 'test', 'test') returning id`;
    await sql`insert into tool_calls (message_id, model_run_id, name, input, status, latency_ms)
      values (${msg!.id}, ${run!.id}, 'get_schedule', '{}', 'ok', 1)`;
    const [ticket] = await sql`insert into tickets (account_id, conversation_id, type)
      values (${personaId}, ${conv!.id}, 'bulk_pickup') returning id, ref`;
    expect(ticket!.ref).toBe(`GD-T-${String(data.history.tickets.length + 1).padStart(6, "0")}`);
    await sql`insert into pending_actions (conversation_id, account_id, kind, payload, expires_at, executed_at, result_ticket_id)
      values (${conv!.id}, ${personaId}, 'bulk_pickup', '{}', now(), now(), ${ticket!.id})`;
    await sql`insert into bulk_bookings (account_id, date, items, fee_cents, ticket_id)
      values (${personaId}, '2026-12-08', '[]', 0, ${ticket!.id})`;
    await sql`insert into rate_limits (key, window_start, count) values ('test', now(), 1)`;
    await sql`update tickets set status = 'resolved', assignee = 'x' where ref = 'GD-T-000001'`;
    await sql`update capability_flags set enabled = false where name = 'billing'`;
    await sql`delete from feedback where id = ${data.history.feedback[0]!.id!}`;
    expect(await fingerprint(RESTORED)).not.toEqual(restored);

    await resetDemo(url);

    expect(await fingerprint(RESTORED)).toEqual(restored);
    expect(await fingerprint(PRESERVED)).toEqual(preserved);
    for (const t of ["pending_actions", "bulk_bookings", "rate_limits", "tool_calls"]) {
      const [row] = await sql.query(`select count(*)::int as n from ${t}`);
      expect(row!.n, t).toBe(0);
    }
    const [after] = await sql`select count(*)::int as n from audit_log`;
    expect(after!.n).toBe(audit!.n + 1);
  });

  it("restarts ticket numbering after the history", async () => {
    await resetDemo(url);
    const [row] = await sql`select last_value::int as n, is_called from ticket_ref_seq`;
    expect(row).toEqual({ n: data.history.tickets.length, is_called: true });
  });

  it("is refused without the flag and changes nothing", async () => {
    const before = await fingerprint([...RESTORED, "audit_log"]);
    await expect(resetDemo(url, { ...process.env, ALLOW_DB_RESET: "0" })).rejects.toThrow("Refusing");
    expect(await fingerprint([...RESTORED, "audit_log"])).toEqual(before);
  });
});
