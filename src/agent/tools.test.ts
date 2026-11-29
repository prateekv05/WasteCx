import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDispatchPort } from "../services/dispatch.ts";
import { REASON_CODES } from "../domain/escalation.ts";
import { toolInputSchemas, type ToolName } from "./tool-schemas.ts";
import { createTools, type ToolContext } from "./tools.ts";

const NAMES: ToolName[] = [
  "escalate_to_human",
  "get_account_summary",
  "get_collection_status",
  "get_schedule",
  "prepare_service_ticket",
];

/** A smallest valid input per tool. */
const VALID: Record<ToolName, Record<string, unknown>> = {
  get_account_summary: {},
  get_schedule: {},
  get_collection_status: {},
  prepare_service_ticket: { type: "missed_pickup" },
  escalate_to_human: { reasonCode: "uncertain", summary: "s", recommendedAction: "a" },
};

const KEYS: Record<ToolName, string[]> = {
  get_account_summary: [],
  get_schedule: ["service"],
  get_collection_status: ["date"],
  prepare_service_ticket: ["containerIssue", "date", "note", "serviceKind", "type"],
  escalate_to_human: ["reasonCode", "recommendedAction", "summary"],
};

/** The database URL is unusable, so every tool that reads data fails inside. */
const broken: ToolContext = {
  session: {
    role: "customer",
    accountId: "00000000-0000-4000-8000-000000000001",
    accountNo: "GD-1001",
  },
  conversationId: "00000000-0000-4000-8000-000000000002",
  deps: {
    databaseUrl: "postgres://user:hunter2@",
    dispatch: createDispatchPort({ stops: async () => [], alerts: async () => [] }),
    clock: { businessNow: () => new Date(0), systemNow: () => new Date(0) },
  },
};

async function call(name: ToolName, input: unknown) {
  const execute = createTools(broken)[name].execute as unknown as (
    input: unknown,
    options: unknown,
  ) => Promise<unknown>;
  return execute(input, { toolCallId: "call-1", messages: [], context: undefined });
}

const accepts = (name: ToolName, input: unknown) =>
  toolInputSchemas[name].safeParse(input).success;

describe("tool set", () => {
  it("has exactly the five tools, each with a description", () => {
    const tools = createTools(broken);
    expect(Object.keys(tools).sort()).toEqual(NAMES);
    for (const name of NAMES) {
      expect(tools[name].description, name).toEqual(expect.any(String));
      expect(tools[name].inputSchema, name).toBe(toolInputSchemas[name]);
    }
  });

  it.each(NAMES)("%s takes only its documented inputs", (name) => {
    expect(Object.keys(toolInputSchemas[name].shape).sort()).toEqual(KEYS[name]);
    expect(accepts(name, VALID[name])).toBe(true);
  });

  const SCOPE_KEYS = ["accountId", "account_id", "accountNo", "customerId", "conversationId"];

  it.each(NAMES.flatMap((name) => SCOPE_KEYS.map((key) => [name, key] as const)))(
    "%s refuses %s",
    async (name, key) => {
      const input = { ...VALID[name], [key]: "GD-1004" };
      expect(accepts(name, input)).toBe(false);
      expect(await call(name, input)).toEqual({ status: "refused", reason: "invalid_input" });
    },
  );
});

describe("input limits", () => {
  const escalation = VALID.escalate_to_human;
  const ticket = VALID.prepare_service_ticket;

  it.each<[string, ToolName, Record<string, unknown>]>([
    ["an impossible date", "get_collection_status", { date: "2026-02-30" }],
    ["a relative date", "get_collection_status", { date: "yesterday" }],
    ["an impossible ticket date", "prepare_service_ticket", { ...ticket, date: "2026-02-30" }],
    ["a blank summary", "escalate_to_human", { ...escalation, summary: "  " }],
    ["a long summary", "escalate_to_human", { ...escalation, summary: "x".repeat(1001) }],
    ["a blank action", "escalate_to_human", { ...escalation, recommendedAction: " " }],
    ["a long action", "escalate_to_human", { ...escalation, recommendedAction: "x".repeat(501) }],
    ["an unknown reason", "escalate_to_human", { ...escalation, reasonCode: "vip" }],
    ["a blank note", "prepare_service_ticket", { ...ticket, note: "   " }],
    ["a long note", "prepare_service_ticket", { ...ticket, note: "x".repeat(501) }],
    ["a bulk ticket", "prepare_service_ticket", { type: "bulk_pickup" }],
    ["an unknown service", "get_schedule", { service: "yard_waste" }],
  ])("refuses %s", async (_name, name, input) => {
    expect(await call(name, input)).toEqual({ status: "refused", reason: "invalid_input" });
  });

  it("accepts text at the limits and trims it", () => {
    const parsed = toolInputSchemas.escalate_to_human.parse({
      reasonCode: "safety",
      summary: `  ${"x".repeat(1000)}  `,
      recommendedAction: "y".repeat(500),
    });
    expect(parsed.summary).toHaveLength(1000);
    expect(accepts("prepare_service_ticket", { ...ticket, note: "n".repeat(500) })).toBe(true);
  });

  it("accepts every reason code", () => {
    for (const reasonCode of REASON_CODES) {
      expect(accepts("escalate_to_human", { ...escalation, reasonCode }), reasonCode).toBe(true);
    }
  });
});

describe("unexpected failures", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(NAMES)("%s answers unavailable and logs no details", async (name) => {
    // An unreadable pickup status always needs a person.
    const escalation =
      name === "get_collection_status"
        ? { escalation: { mode: "required", reason: "data_unavailable" } }
        : {};
    expect(await call(name, VALID[name])).toEqual({ status: "unavailable", ...escalation });

    expect(console.error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain(name);
    expect(logged).not.toContain("hunter2");
  });
});
