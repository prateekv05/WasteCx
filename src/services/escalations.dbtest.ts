import { neon } from "@neondatabase/serverless";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDemo } from "../db/seed/reset.ts";
import { ForbiddenError, type ServiceDeps, type ServiceResult } from "./context.ts";
import { escalate, type EscalationInput } from "./escalations.ts";
import { counts, customer, openConversation, testDeps, testUrl } from "./test-support.ts";

const url = testUrl();
const sql = neon(url);
const deps = testDeps();

let baseline: Awaited<ReturnType<typeof counts>>;
const addedTickets = async () => (await counts()).tickets - baseline.tickets;

beforeEach(async () => {
  await resetDemo(url);
  baseline = await counts();
});

function data<T>(result: ServiceResult<T>): T {
  if (result.status !== "ok") throw new Error(`Expected ok, got ${JSON.stringify(result)}`);
  return result.data;
}

const request = (extra: Partial<EscalationInput> = {}): EscalationInput => ({
  reasonCode: "customer_request",
  summary: "Customer asked for a person.",
  recommendedAction: "Call back.",
  ...extra,
});

async function signIn(accountNo: string) {
  const session = await customer(accountNo);
  const conversationId = await openConversation(session);
  const send = (extra: Partial<EscalationInput> = {}, using: ServiceDeps = deps) =>
    escalate(session, using, conversationId, request(extra));
  return { session, conversationId, send };
}

describe("escalate", () => {
  it("opens a ticket, marks the conversation and leaves a trail", async () => {
    const { send, conversationId } = await signIn("GD-1001");

    const result = data(await send());

    expect(result).toEqual({
      ticketRef: expect.stringMatching(/^GD-T-\d{6}$/),
      reasonCode: "customer_request",
      priority: "normal",
      alreadyOpen: false,
      safetyInstruction: null,
    });
    const [row] = await sql`select t.*, c.status as conversation_status from tickets t
      join conversations c on c.id = t.conversation_id where t.ref = ${result.ticketRef}`;
    expect(row).toMatchObject({
      conversation_id: conversationId,
      conversation_status: "escalated",
      type: "general",
      escalated: true,
      reason_code: "customer_request",
      service_date: null,
      ai_summary: "Customer asked for a person.",
      recommended_action: "Call back.",
    });
    expect(
      await sql`select actor_role, kind from ticket_events where ticket_id = ${row!.id}`,
    ).toEqual([{ actor_role: "agent", kind: "escalated" }]);
    // By ticket ID: a demo reset restarts ticket numbers but keeps the audit log.
    expect(
      await sql`select actor_role, actor_id, action, target from audit_log
        where detail->>'ticketId' = ${row!.id}`,
    ).toEqual([
      { actor_role: "agent", actor_id: "GD-1001", action: "escalated", target: result.ticketRef },
    ]);
  });

  it("makes one ticket from five parallel requests for one reason", async () => {
    const { send } = await signIn("GD-1001");

    const results = (await Promise.all(Array.from({ length: 5 }, () => send()))).map(data);

    expect(new Set(results.map((r) => r.ticketRef)).size).toBe(1);
    expect(results.filter((r) => !r.alreadyOpen)).toHaveLength(1);
    expect(await addedTickets()).toBe(1);
  });

  it("adds new details from a repeat request to the open ticket, once", async () => {
    const { send } = await signIn("GD-1001");
    const fire = { reasonCode: "safety", summary: "Fire in my cart." } as const;
    const hurt = { ...fire, summary: "Someone is hurt now." };
    const first = data(await send(fire));

    const repeats = await Promise.all([send(hurt), send(hurt), send(fire)]);
    data(await send(hurt));

    for (const repeat of repeats.map(data)) {
      expect(repeat).toMatchObject({ ticketRef: first.ticketRef, alreadyOpen: true });
    }
    expect(
      await sql`select e.actor_role, e.kind, e.note from ticket_events e
        join tickets t on t.id = e.ticket_id where t.ref = ${first.ticketRef}
        order by e.created_at`,
    ).toEqual([
      { actor_role: "agent", kind: "escalated", note: null },
      {
        actor_role: "agent",
        kind: "escalation_update",
        note: "Someone is hurt now.\nRecommended action: Call back.",
      },
    ]);
    expect(await addedTickets()).toBe(1);
  });

  it("opens a second ticket for a second reason", async () => {
    const { send } = await signIn("GD-1001");
    const first = data(await send());
    const second = data(await send({ reasonCode: "uncertain" }));

    expect(second.ticketRef).not.toBe(first.ticketRef);
    expect(await addedTickets()).toBe(2);
  });

  it.each([
    ["safety", "general", "urgent", "If anyone is in danger, call emergency services now."],
    ["refund_request", "billing_dispute", "high", null],
    ["cancellation", "service_change", "high", null],
    ["collection_dispute", "collection_dispute", "normal", null],
  ] as const)("sets type and priority for %s", async (reasonCode, type, priority, safety) => {
    const { send } = await signIn("GD-1001");

    const result = data(await send({ reasonCode }));

    expect(result).toMatchObject({ priority, safetyInstruction: safety });
    const [row] = await sql`select type, priority from tickets where ref = ${result.ticketRef}`;
    expect(row).toEqual({ type, priority });
  });

  it("works while dispatch is down", async () => {
    const { send } = await signIn("GD-1009");
    const down = testDeps({ dispatchFail: true });

    expect(data(await send({ reasonCode: "data_unavailable" }, down)).alreadyOpen).toBe(false);
  });

  it("files the ticket under the signed-in account, whatever the text names", async () => {
    const { send } = await signIn("GD-1001");

    const { ticketRef } = data(
      await send({ reasonCode: "security", summary: "Asked about account GD-1004." }),
    );

    const [row] = await sql`select a.account_no from tickets t
      join accounts a on a.id = t.account_id where t.ref = ${ticketRef}`;
    expect(row!.account_no).toBe("GD-1001");
  });

  it("cannot escalate inside another account's conversation", async () => {
    const victim = await signIn("GD-1004");
    const other = await customer("GD-1001");

    expect(await escalate(other, deps, victim.conversationId, request())).toEqual({
      status: "refused",
      reason: "not_found",
    });
    expect(await escalate(other, deps, "abc", request())).toEqual({
      status: "refused",
      reason: "not_found",
    });
    expect(await addedTickets()).toBe(0);
    const [conversation] = await sql`select status from conversations
      where id = ${victim.conversationId}`;
    expect(conversation!.status).toBe("open");
  });

  it("refuses staff", async () => {
    const { conversationId } = await signIn("GD-1001");
    await expect(
      escalate({ role: "staff", actorId: "demo-staff" }, deps, conversationId, request()),
    ).rejects.toThrow(ForbiddenError);
  });
});
