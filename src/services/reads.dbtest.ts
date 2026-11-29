import { neon } from "@neondatabase/serverless";
import { beforeAll, describe, expect, it } from "vitest";
import { resetDemo } from "../db/seed/reset.ts";
import { DEMO_PERSONAS } from "../lib/demo-personas.ts";
import { getAccountSummary } from "./account.ts";
import { getCollectionStatus } from "./collection.ts";
import type { ServiceResult } from "./context.ts";
import { getSchedule } from "./schedule.ts";
import { resolveSession } from "./session.ts";
import { customer, testDeps, testUrl } from "./test-support.ts";

const url = testUrl();
const deps = testDeps();

beforeAll(() => resetDemo(url));

function data<T>(result: ServiceResult<T>): T {
  if (result.status !== "ok") throw new Error(`Expected ok, got ${JSON.stringify(result)}`);
  return result.data;
}

const status = async (accountNo: string, input: { date?: string } = {}) =>
  data(await getCollectionStatus(await customer(accountNo), deps, input));

const schedule = async (accountNo: string) =>
  data(await getSchedule(await customer(accountNo), deps, {}));

describe("resolveSession", () => {
  it("resolves a persona to its own account ID", async () => {
    const [row] = await neon(url)`select id from accounts where account_no = 'GD-1004'`;
    expect(await resolveSession({ role: "customer", accountNo: "GD-1004" }, url)).toEqual({
      role: "customer",
      accountId: row!.id,
      accountNo: "GD-1004",
    });
  });

  it("refuses an account that exists but is not a demo persona", async () => {
    const personas = DEMO_PERSONAS.map((p) => p.accountNo);
    const [row] = await neon(url).query(
      "select account_no from accounts where not (account_no = any($1)) limit 1",
      [personas],
    );
    expect(row).toBeDefined();
    expect(
      await resolveSession({ role: "customer", accountNo: row!.account_no as string }, url),
    ).toBeNull();
  });

  it("gives staff and manager fixed actor IDs, and nobody for no claims", async () => {
    expect(await resolveSession({ role: "staff" }, url)).toEqual({
      role: "staff",
      actorId: "demo-staff",
    });
    expect(await resolveSession({ role: "manager" }, url)).toEqual({
      role: "manager",
      actorId: "demo-manager",
    });
    expect(await resolveSession(null, url)).toBeNull();
  });
});

describe("getCollectionStatus at the demo moment", () => {
  it.each([
    ["GD-1001", "2026-12-02", ["not_yet_due", "not_yet_due"]],
    ["GD-1002", "2026-12-01", ["offer_return_trip"]],
    ["GD-1003", "2026-12-01", ["completed"]],
    ["GD-1004", "2026-12-01", ["report_missed"]],
    ["GD-1005", "2026-12-01", ["confirm_access"]],
    ["GD-1006", "2026-12-01", ["contaminated", "completed"]],
    ["GD-1007", "2026-11-17", ["account_suspended"]],
    ["GD-1008", "2026-12-02", ["delayed"]],
    ["GD-1009", "2026-12-01", ["status_unavailable"]],
    ["GD-1010", "2026-11-27", ["completed"]],
    ["GD-1011", "2026-11-28", ["completed"]],
    ["GD-1012", "2026-11-30", ["report_missed"]],
    ["GD-1013", "2026-11-30", ["window_passed"]],
    ["GD-2001", "2026-11-30", ["completed"]],
  ])("%s defaults to %s", async (accountNo, date, codes) => {
    const result = await status(accountNo);
    expect(result.date).toBe(date);
    expect(result.noPickup).toBe(false);
    expect(result.stops.map((s) => s.decision.code)).toEqual(codes);
  });

  it("carries the recorded facts for each persona state", async () => {
    expect((await status("GD-1001")).stops.map((s) => s.eta)).toEqual([
      "2026-12-02T21:30:00.000Z",
      "2026-12-02T21:30:00.000Z",
    ]);
    expect((await status("GD-1002")).stops[0]).toMatchObject({
      driverNote: "Cart not at curb at 07:12",
      decision: { feeCents: 1500, ticketKind: "return_trip" },
    });
    expect((await status("GD-1003")).stops[0]!.completedAt).toBe("2026-12-01T15:14:00.000Z");
    expect((await status("GD-1004")).stops[0]!.decision.recoveryDate).toBe("2026-12-03");
    expect((await status("GD-1006")).stops.map((s) => s.service)).toEqual(["recycling", "trash"]);
    expect((await status("GD-1008")).stops[0]).toMatchObject({
      newDate: "2026-12-03",
      alertMessage: expect.stringContaining("Icy roads on route N-03"),
    });
  });

  it("treats a future pickup day as not yet due and other days as no pickup", async () => {
    const next = await status("GD-1004", { date: "2026-12-08" });
    expect(next.stops).toHaveLength(1);
    expect(next.stops[0]).toMatchObject({ status: null, decision: { code: "not_yet_due" } });

    expect(await status("GD-1004", { date: "2026-12-09" })).toMatchObject({
      noPickup: true,
      stops: [],
    });
  });

  it("says a suspended account is on hold even on a day with no stop", async () => {
    const result = await status("GD-1007", { date: "2026-12-02" });
    expect(result.noPickup).toBe(false);
    expect(result.stops.map((s) => s.decision.code)).toEqual(["account_suspended"]);
    expect(result.stops[0]!.decision.escalation).toEqual({
      mode: "required",
      reason: "account_suspended",
    });
  });

  it("finds a moved stop by its new date", async () => {
    const result = await status("GD-1008", { date: "2026-12-03" });
    expect(result.stops).toHaveLength(1);
    expect(result.stops[0]).toMatchObject({
      serviceDate: "2026-12-02",
      newDate: "2026-12-03",
      decision: { code: "delayed" },
    });
  });
});

describe("getSchedule", () => {
  it.each([
    ["GD-1001", "2026-12-02"],
    ["GD-1002", "2026-12-08"],
    ["GD-1008", "2026-12-03"],
    ["GD-1010", "2026-12-03"],
    ["GD-1011", "2026-12-04"],
    ["GD-2001", "2026-12-03"],
  ])("%s is next picked up on %s", async (accountNo, nextDate) => {
    expect((await schedule(accountNo)).nextDate).toBe(nextDate);
  });

  it("shows the Christmas shift with its reason", async () => {
    const result = await schedule("GD-1011");
    expect(result).toMatchObject({ asOfDate: "2026-12-02", setoutTime: "07:00", onHold: false });
    expect(result.pickups.find((p) => p.date === "2026-12-26")).toMatchObject({
      scheduledDate: "2026-12-25",
      movedBy: "holiday",
      reason: "Christmas",
    });
  });

  it("explains a delay with the service alert and keeps today's ETA", async () => {
    expect((await schedule("GD-1008")).pickups[0]).toMatchObject({
      date: "2026-12-03",
      movedBy: "delay",
      reason: expect.stringContaining("Icy roads"),
    });
    expect((await schedule("GD-1001")).pickups[0]).toMatchObject({
      date: "2026-12-02",
      eta: "2026-12-02T21:30:00.000Z",
    });
  });

  it("filters by service", async () => {
    const result = data(
      await getSchedule(await customer("GD-1001"), deps, { service: "recycling" }),
    );
    expect(new Set(result.pickups.map((p) => p.service))).toEqual(new Set(["recycling"]));
  });

  it("puts a suspended account on hold with no pickups", async () => {
    expect(await schedule("GD-1007")).toMatchObject({ onHold: true, nextDate: null, pickups: [] });
  });
});

describe("getAccountSummary", () => {
  it("reports balance, status and prices", async () => {
    expect(data(await getAccountSummary(await customer("GD-1007"), deps))).toMatchObject({
      accountNo: "GD-1007",
      status: "suspended",
      balanceCents: 14200,
    });
    const summary = data(await getAccountSummary(await customer("GD-1001"), deps));
    expect(summary.services.reduce((total, s) => total + s.monthlyCents, 0)).toBe(3200);
  });
});

describe("when dispatch is down", () => {
  const down = testDeps({ dispatchFail: true });

  it("reports schedule and status as unavailable but still reads the account", async () => {
    const session = await customer("GD-1004");
    expect(await getSchedule(session, down, {})).toEqual({ status: "unavailable" });
    expect(await getCollectionStatus(session, down, {})).toEqual({ status: "unavailable" });
    expect((await getAccountSummary(session, down)).status).toBe("ok");
  });

  it("still says a suspended account is on hold", async () => {
    const result = data(await getCollectionStatus(await customer("GD-1007"), down, {}));
    expect(result.date).toBe("2026-12-02");
    expect(result.stops.map((s) => s.decision.code)).toEqual(["account_suspended"]);
  });
});
