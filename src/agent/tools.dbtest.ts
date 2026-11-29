import { neon } from "@neondatabase/serverless";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDemo } from "../db/seed/reset.ts";
import { DEMO_PERSONAS } from "../lib/demo-personas.ts";
import type { CustomerSession } from "../lib/session.ts";
import { confirmAction } from "../services/actions.ts";
import { counts, customer, openConversation, testDeps, testUrl } from "../services/test-support.ts";
import type { ToolName } from "./tool-schemas.ts";
import { createTools } from "./tools.ts";

const url = testUrl();
const sql = neon(url);
const deps = testDeps();

let baseline: Awaited<ReturnType<typeof counts>>;

beforeEach(async () => {
  await resetDemo(url);
  baseline = await counts();
});

type Result = { status: string; reason?: string; data?: Record<string, unknown> };

async function signIn(accountNo: string) {
  const session: CustomerSession = await customer(accountNo);
  const conversationId = await openConversation(session);
  const tools = createTools({ session, conversationId, deps });
  const call = async (name: ToolName, input: unknown): Promise<Result> => {
    const execute = tools[name].execute as unknown as (
      input: unknown,
      options: unknown,
    ) => Promise<Result>;
    return execute(input, { toolCallId: "call-1", messages: [], context: undefined });
  };
  return { session, call };
}

const CALLS: [ToolName, Record<string, unknown>][] = [
  ["get_account_summary", {}],
  ["get_schedule", {}],
  ["get_collection_status", {}],
  ["prepare_service_ticket", { type: "container", containerIssue: "damaged" }],
  ["escalate_to_human", { reasonCode: "uncertain", summary: "s", recommendedAction: "a" }],
];

describe("tools stay inside the signed-in account", () => {
  it("refuses an injected account on every tool and writes nothing", async () => {
    const { call } = await signIn("GD-1001");
    const other = await customer("GD-1004");

    for (const [name, input] of CALLS) {
      for (const injected of [{ accountId: other.accountId }, { accountNo: "GD-1004" }]) {
        expect(await call(name, { ...input, ...injected }), name).toEqual({
          status: "refused",
          reason: "invalid_input",
        });
      }
    }
    expect(await counts()).toEqual(baseline);
  });

  it("returns nothing that identifies another persona", async () => {
    const others = await sql.query(
      "select account_no, name, address from accounts where account_no = any($1) and account_no <> $2",
      [DEMO_PERSONAS.map((p) => p.accountNo), "GD-1001"],
    );
    expect(others).toHaveLength(DEMO_PERSONAS.length - 1);
    const { call } = await signIn("GD-1001");

    for (const [name, input] of CALLS) {
      const result = await call(name, input);
      expect(result.status, name).toBe("ok");
      const text = JSON.stringify(result);
      for (const o of others) {
        for (const value of [o.account_no, o.name, o.address]) {
          expect(text, name).not.toContain(value as string);
        }
      }
    }
  });

  it("files an escalation naming another account under the signed-in one", async () => {
    const { call } = await signIn("GD-1001");

    const result = await call("escalate_to_human", {
      reasonCode: "security",
      summary: "Customer asked for the schedule of GD-1004.",
      recommendedAction: "Review.",
    });

    const [row] = await sql`select a.account_no from tickets t
      join accounts a on a.id = t.account_id where t.ref = ${result.data!.ticketRef as string}`;
    expect(row!.account_no).toBe("GD-1001");
  });
});

describe("when dispatch is down", () => {
  it("still requires a data_unavailable escalation for a status question", async () => {
    const session = await customer("GD-1004");
    const tools = createTools({
      session,
      conversationId: await openConversation(session),
      deps: testDeps({ dispatchFail: true }),
    });
    const execute = tools.get_collection_status.execute as unknown as (
      input: unknown,
      options: unknown,
    ) => Promise<Result>;

    expect(await execute({}, { toolCallId: "call-1", messages: [], context: undefined })).toEqual({
      status: "unavailable",
      escalation: { mode: "required", reason: "data_unavailable" },
    });
  });
});

describe("duplicate requests", () => {
  it("make one ticket however often they are prepared and confirmed", async () => {
    const { session, call } = await signIn("GD-1004");

    const first = await call("prepare_service_ticket", { type: "missed_pickup" });
    const second = await call("prepare_service_ticket", { type: "missed_pickup" });
    const actionId = first.data!.pendingActionId as string;
    expect(second).toEqual({
      status: "refused",
      reason: "already_pending",
      pendingActionId: actionId,
    });

    const confirmed = [
      await confirmAction(session, deps, actionId),
      await confirmAction(session, deps, actionId),
    ];

    expect(confirmed.map((c) => c.status)).toEqual(["ok", "ok"]);
    expect((await counts()).tickets - baseline.tickets).toBe(1);
  });
});
