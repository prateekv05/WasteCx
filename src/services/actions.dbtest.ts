import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDemo } from "../db/seed/reset.ts";
import { ACCESS_NOTICE, confirmAction, prepareServiceTicket, type PrepareInput } from "./actions.ts";
import { ForbiddenError, type ServiceDeps, type ServiceResult } from "./context.ts";
import { counts, customer, openConversation, testDeps, testUrl } from "./test-support.ts";

const url = testUrl();
const sql = neon(url);
const deps = testDeps();
const NOTHING = { pendingActions: 0, tickets: 0, ticketEvents: 0 };

/** Counts relative to the freshly reset database, whose history already has tickets. */
let baseline: Awaited<ReturnType<typeof counts>>;
const added = async () => {
  const now = await counts();
  return {
    pendingActions: now.pendingActions - baseline.pendingActions,
    tickets: now.tickets - baseline.tickets,
    ticketEvents: now.ticketEvents - baseline.ticketEvents,
  };
};

beforeEach(async () => {
  await resetDemo(url);
  baseline = await counts();
});

function data<T>(result: ServiceResult<T>): T {
  if (result.status !== "ok") throw new Error(`Expected ok, got ${JSON.stringify(result)}`);
  return result.data;
}

async function signIn(accountNo: string) {
  const session = await customer(accountNo);
  const conversationId = await openConversation(session);
  const prepare = (input: PrepareInput, using: ServiceDeps = deps) =>
    prepareServiceTicket(session, using, conversationId, input);
  const confirm = (actionId: string, using: ServiceDeps = deps) =>
    confirmAction(session, using, actionId);
  return { session, conversationId, prepare, confirm };
}

const ticket = async (ref: string) => {
  const [row] = await sql`select t.*, t.service_date::text as day, a.account_no
    from tickets t join accounts a on a.id = t.account_id where t.ref = ${ref}`;
  return row!;
};

const action = async (id: string) => {
  const [row] = await sql`select * from pending_actions where id = ${id}`;
  return row!;
};

/** Ten minutes of real time pass; the demo moment stays put. */
const T0 = new Date("2027-01-01T00:00:00Z");
const at = (minutes: number) =>
  testDeps({ systemNow: () => new Date(T0.getTime() + minutes * 60_000) });

const MISSED: PrepareInput = { type: "missed_pickup" };
const DAMAGED: PrepareInput = { type: "container", containerIssue: "damaged" };

describe("prepare then confirm", () => {
  it("writes only a pending action until the customer confirms", async () => {
    const { prepare } = await signIn("GD-1004");

    const prepared = data(await prepare({ ...MISSED, note: "Still at the curb" }, at(0)));

    expect(prepared).toMatchObject({
      kind: "missed_pickup",
      expiresAt: "2027-01-01T00:10:00.000Z",
      payload: {
        date: "2026-12-01",
        serviceKinds: ["trash"],
        feeCents: null,
        containerIssue: null,
        note: "Still at the curb",
        accessNotice: null,
      },
    });
    expect(await added()).toEqual({ ...NOTHING, pendingActions: 1 });
  });

  it("turns a missed pickup into one ticket with an event and an audit row", async () => {
    const { prepare, confirm, conversationId } = await signIn("GD-1004");
    const { pendingActionId } = data(await prepare({ ...MISSED, note: "Still at the curb" }));

    const { ticketRef, alreadyExecuted } = data(await confirm(pendingActionId));

    expect(alreadyExecuted).toBe(false);
    expect(await ticket(ticketRef)).toMatchObject({
      account_no: "GD-1004",
      conversation_id: conversationId,
      type: "missed_pickup",
      day: "2026-12-01",
      status: "open",
      priority: "normal",
      escalated: false,
      ai_summary: "Services: trash. Note: Still at the curb",
      fee_cents: null,
    });
    expect(await added()).toEqual({ pendingActions: 1, tickets: 1, ticketEvents: 1 });
    // By ticket ID: a demo reset restarts ticket numbers but keeps the audit log.
    const { id } = await ticket(ticketRef);
    expect(
      await sql`select actor_role, actor_id, action, target from audit_log
        where detail->>'ticketId' = ${id}`,
    ).toEqual([
      { actor_role: "customer", actor_id: "GD-1004", action: "ticket_created", target: ticketRef },
    ]);
    const done = await action(pendingActionId);
    expect(done.executed_at).not.toBeNull();
    expect(done.result_ticket_id).toBe((await ticket(ticketRef)).id);
  });

  it("records the return-trip fee on the ticket and bills nothing", async () => {
    const invoiceLines = async () =>
      (await sql`select count(*)::int as n from invoice_lines`)[0]!.n as number;
    const before = await invoiceLines();
    const { prepare, confirm } = await signIn("GD-1002");

    const prepared = data(await prepare({ type: "return_trip" }));
    const { ticketRef } = data(await confirm(prepared.pendingActionId));

    expect(prepared.payload.feeCents).toBe(1500);
    expect(await ticket(ticketRef)).toMatchObject({ type: "return_trip", fee_cents: 1500 });
    expect(await invoiceLines()).toBe(before);
  });

  it("asks a blocked customer to confirm access by confirming", async () => {
    const { prepare, confirm } = await signIn("GD-1005");

    const prepared = data(await prepare(MISSED));

    expect(prepared.payload.accessNotice).toBe(ACCESS_NOTICE);
    expect(data(await confirm(prepared.pendingActionId)).alreadyExecuted).toBe(false);
  });

  it("accepts a missed pickup still inside the North window", async () => {
    const { prepare } = await signIn("GD-1012");
    expect(data(await prepare(MISSED)).payload.date).toBe("2026-11-30");
  });

  it("creates a container ticket with no service date", async () => {
    const { prepare, confirm } = await signIn("GD-1001");

    const prepared = data(await prepare(DAMAGED));
    const { ticketRef } = data(await confirm(prepared.pendingActionId));

    expect(prepared.payload).toMatchObject({ date: null, containerIssue: "damaged" });
    expect(await ticket(ticketRef)).toMatchObject({ type: "container", day: null });
  });
});

describe("what the ticket keeps", () => {
  it.each<[string, string, PrepareInput, string]>([
    [
      "the container problem, cart and note",
      "GD-1001",
      { type: "container", containerIssue: "missing", serviceKind: "recycling", note: "Gone since Monday" },
      "Container: missing (recycling). Note: Gone since Monday",
    ],
    ["a container problem alone", "GD-1001", { type: "container", containerIssue: "damaged" }, "Container: damaged."],
    [
      "the access confirmation",
      "GD-1005",
      { type: "missed_pickup" },
      "Services: trash. Customer confirmed access is clear.",
    ],
  ])("records %s", async (_name, accountNo, input, summary) => {
    const { prepare, confirm } = await signIn(accountNo);
    const { pendingActionId } = data(await prepare(input));

    const { ticketRef } = data(await confirm(pendingActionId));

    expect((await ticket(ticketRef)).ai_summary).toBe(summary);
  });
});

describe("refusals write nothing", () => {
  it.each([
    ["not yet due", "GD-1001", MISSED, { reason: "not_eligible", decisionCode: "not_yet_due" }],
    ["window passed", "GD-1013", MISSED, { reason: "not_eligible", decisionCode: "window_passed" }],
    ["completed", "GD-1003", MISSED, { reason: "not_eligible", decisionCode: "completed" }],
    ["wrong ticket type", "GD-1004", { type: "return_trip" }, { reason: "not_eligible", decisionCode: "report_missed" }],
    ["a future pickup", "GD-1004", { ...MISSED, date: "2026-12-08" }, { reason: "not_eligible", decisionCode: "not_yet_due" }],
    ["a day with no pickup", "GD-1004", { ...MISSED, date: "2026-12-09" }, { reason: "not_eligible" }],
    ["a service not subscribed", "GD-1002", { type: "return_trip", serviceKind: "recycling" }, { reason: "not_eligible" }],
    ["suspended, missed", "GD-1007", MISSED, { reason: "account_suspended" }],
    ["suspended, container", "GD-1007", DAMAGED, { reason: "account_suspended" }],
    ["cart size change", "GD-1001", { type: "container", containerIssue: "wrong_size" }, { reason: "service_change" }],
    ["no container issue", "GD-1001", { type: "container" }, { reason: "missing_container_issue" }],
  ] as const)("%s", async (_name, accountNo, input, refusal) => {
    const { prepare } = await signIn(accountNo);

    expect(await prepare(input)).toEqual({ status: "refused", ...refusal });
    expect(await added()).toEqual(NOTHING);
  });
});

describe("duplicates", () => {
  it("makes one pending action from five parallel requests", async () => {
    const { prepare } = await signIn("GD-1004");

    const results = await Promise.all(Array.from({ length: 5 }, () => prepare(MISSED)));

    const ok = results.flatMap((r) => (r.status === "ok" ? [r.data.pendingActionId] : []));
    const refused = results.flatMap((r) => (r.status === "refused" ? [r] : []));
    expect(ok).toHaveLength(1);
    expect(refused).toHaveLength(4);
    for (const r of refused) {
      expect(r).toMatchObject({ reason: "already_pending", pendingActionId: ok[0] });
    }
    expect(await added()).toEqual({ ...NOTHING, pendingActions: 1 });
  });

  it("makes one ticket from five parallel confirms", async () => {
    const { prepare, confirm } = await signIn("GD-1004");
    const { pendingActionId } = data(await prepare(MISSED));

    const results = await Promise.all(Array.from({ length: 5 }, () => confirm(pendingActionId)));

    const outcomes = results.map(data);
    expect(new Set(outcomes.map((o) => o.ticketRef)).size).toBe(1);
    expect(outcomes.filter((o) => !o.alreadyExecuted)).toHaveLength(1);
    expect(await added()).toEqual({ pendingActions: 1, tickets: 1, ticketEvents: 1 });
  });

  it("refuses to prepare again once the ticket is open", async () => {
    const { prepare, confirm } = await signIn("GD-1004");
    const { pendingActionId } = data(await prepare(MISSED));
    const { ticketRef } = data(await confirm(pendingActionId));

    expect(await prepare(MISSED)).toEqual({
      status: "refused",
      reason: "already_open",
      ticketRef,
    });
    expect(await added()).toEqual({ pendingActions: 1, tickets: 1, ticketEvents: 1 });
  });

  it("allows one open container request or ticket at a time", async () => {
    const { prepare, confirm } = await signIn("GD-1001");
    const { pendingActionId } = data(await prepare(DAMAGED));
    const missing: PrepareInput = { type: "container", containerIssue: "missing" };

    expect(await prepare(missing)).toMatchObject({ reason: "already_pending", pendingActionId });
    const { ticketRef } = data(await confirm(pendingActionId));
    expect(await prepare(missing)).toMatchObject({ reason: "already_open", ticketRef });
  });

  it("checks duplicates across all of an account's conversations", async () => {
    const first = await signIn("GD-1004");
    const second = await signIn("GD-1004");
    const { pendingActionId } = data(await first.prepare(MISSED));

    expect(await second.prepare(MISSED)).toMatchObject({
      reason: "already_pending",
      pendingActionId,
    });
  });

  it("returns an open ticket found at confirm time instead of creating a second", async () => {
    const { prepare, confirm, session } = await signIn("GD-1004");
    const { pendingActionId } = data(await prepare(MISSED));
    const [existing] = await sql`insert into tickets (account_id, type, service_date)
      values (${session.accountId}, 'missed_pickup', '2026-12-01') returning ref, id`;

    expect(data(await confirm(pendingActionId))).toEqual({
      ticketRef: existing!.ref,
      alreadyExecuted: true,
    });
    expect((await action(pendingActionId)).result_ticket_id).toBe(existing!.id);
    expect((await added()).tickets).toBe(1);
  });
});

describe("expiry and drift", () => {
  it("refuses a confirm ten minutes later and allows a new request", async () => {
    const { prepare, confirm } = await signIn("GD-1004");
    const { pendingActionId } = data(await prepare(MISSED, at(0)));

    expect(await confirm(pendingActionId, at(10))).toEqual({ status: "refused", reason: "expired" });
    expect((await added()).tickets).toBe(0);

    const again = data(await prepare(MISSED, at(10)));
    expect(again.pendingActionId).not.toBe(pendingActionId);
  });

  const AFTER_WINDOW = testDeps({ businessNow: "2026-12-02T18:00:01-06:00" });

  it("still returns the ticket on a repeat confirm after the window closed", async () => {
    const { prepare, confirm } = await signIn("GD-1004");
    const { pendingActionId } = data(await prepare(MISSED));
    const { ticketRef } = data(await confirm(pendingActionId));

    expect(data(await confirm(pendingActionId, AFTER_WINDOW))).toEqual({
      ticketRef,
      alreadyExecuted: true,
    });
  });

  it("refuses a first confirm after the window closed", async () => {
    const { prepare, confirm } = await signIn("GD-1004");
    const { pendingActionId } = data(await prepare(MISSED));

    expect(await confirm(pendingActionId, AFTER_WINDOW)).toEqual({
      status: "refused",
      reason: "not_eligible",
      decisionCode: "window_passed",
    });
    expect((await added()).tickets).toBe(0);
  });

  it("refuses when the fee shown is no longer the fee", async () => {
    const { prepare, confirm } = await signIn("GD-1002");
    const { pendingActionId } = data(await prepare({ type: "return_trip" }));
    await sql`update pending_actions set payload = jsonb_set(payload, '{feeCents}', '900')
      where id = ${pendingActionId}`;

    expect(await confirm(pendingActionId)).toEqual({ status: "refused", reason: "changed" });
    expect((await added()).tickets).toBe(0);
  });

  it("lets the customer ask again after the terms changed", async () => {
    const { prepare, confirm } = await signIn("GD-1002");
    const first = data(await prepare({ type: "return_trip" }));
    await sql`update pending_actions set payload = jsonb_set(payload, '{feeCents}', '900')
      where id = ${first.pendingActionId}`;
    await confirm(first.pendingActionId);

    const again = data(await prepare({ type: "return_trip" }));

    expect(again.pendingActionId).not.toBe(first.pendingActionId);
    expect(again.payload.feeCents).toBe(1500);
    expect(data(await confirm(again.pendingActionId)).alreadyExecuted).toBe(false);
    expect((await added()).tickets).toBe(1);
  });

  it("asks again when access now has to be confirmed", async () => {
    const { prepare, confirm } = await signIn("GD-1005");
    const { pendingActionId } = data(await prepare(MISSED));
    // As if the request was prepared before dispatch reported the cart as blocked.
    await sql`update pending_actions set payload = jsonb_set(payload, '{accessNotice}', 'null')
      where id = ${pendingActionId}`;

    expect(await confirm(pendingActionId)).toEqual({ status: "refused", reason: "changed" });
    expect((await added()).tickets).toBe(0);
    expect(data(await prepare(MISSED)).payload.accessNotice).toBe(ACCESS_NOTICE);
  });

  it("writes nothing while dispatch is down", async () => {
    const down = testDeps({ dispatchFail: true });
    const { prepare, confirm } = await signIn("GD-1004");

    expect(await prepare(MISSED, down)).toEqual({ status: "unavailable" });
    expect(await added()).toEqual(NOTHING);

    const { pendingActionId } = data(await prepare(MISSED));
    expect(await confirm(pendingActionId, down)).toEqual({ status: "unavailable" });
    expect((await added()).tickets).toBe(0);
  });

  it("does not confirm bulk pickups yet", async () => {
    const { confirm, session, conversationId } = await signIn("GD-1001");
    const [row] = await sql`insert into pending_actions
      (conversation_id, account_id, kind, payload, expires_at)
      values (${conversationId}, ${session.accountId}, 'bulk_pickup', '{}', now() + interval '1 hour')
      returning id`;

    expect(await confirm(row!.id as string)).toEqual({ status: "refused", reason: "unsupported" });
    expect((await added()).tickets).toBe(0);
  });
});

describe("one account cannot act on another", () => {
  const NOT_FOUND = { status: "refused", reason: "not_found" };

  it("cannot confirm another account's pending action", async () => {
    const victim = await signIn("GD-1004");
    const other = await signIn("GD-1001");
    const { pendingActionId } = data(await victim.prepare(MISSED));

    expect(await other.confirm(pendingActionId)).toEqual(NOT_FOUND);
    expect((await action(pendingActionId)).executed_at).toBeNull();
    expect((await added()).tickets).toBe(0);
  });

  it("cannot prepare inside another account's conversation", async () => {
    const victim = await signIn("GD-1004");
    const other = await signIn("GD-1001");

    expect(await prepareServiceTicket(other.session, deps, victim.conversationId, DAMAGED)).toEqual(
      NOT_FOUND,
    );
    expect(await added()).toEqual(NOTHING);
  });

  it.each(["", "abc", randomUUID()])("answers not_found for action ID %j", async (id) => {
    const { confirm } = await signIn("GD-1001");
    expect(await confirm(id)).toEqual(NOT_FOUND);
  });

  it.each(["", "abc", randomUUID()])("answers not_found for conversation ID %j", async (id) => {
    const session = await customer("GD-1001");
    expect(await prepareServiceTicket(session, deps, id, DAMAGED)).toEqual(NOT_FOUND);
  });

  it("refuses staff", async () => {
    const { conversationId } = await signIn("GD-1001");
    const staff = { role: "staff", actorId: "demo-staff" } as const;

    await expect(prepareServiceTicket(staff, deps, conversationId, DAMAGED)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(confirmAction(staff, deps, randomUUID())).rejects.toThrow(ForbiddenError);
  });
});
