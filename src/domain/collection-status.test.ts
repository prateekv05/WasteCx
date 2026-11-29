import { describe, expect, it } from "vitest";
import { decideCollectionStatus } from "./collection-status";
import type { StopFact, StopStatus } from "./schedule";

const holidays = ["2026-11-26", "2026-12-25"];
const NORTH = { timeZone: "America/Chicago", reportWindowHours: 48, returnTripFeeCents: 1500 };
const SOUTH = { ...NORTH, reportWindowHours: 24 };
const DEMO_NOW = "2026-12-02T14:00:00-06:00";

function stop(status: StopStatus, serviceDate = "2026-12-01", extra: Partial<StopFact> = {}): StopFact {
  return {
    serviceKind: "trash",
    serviceDate,
    status,
    newDate: null,
    completedAt: status === "completed" ? new Date(`${serviceDate}T15:14:00Z`) : null,
    eta: null,
    driverNote: null,
    ...extra,
  };
}

function decide(
  fact: StopFact | null,
  options: { now?: string; district?: typeof NORTH; suspended?: boolean } = {},
) {
  return decideCollectionStatus({
    accountStatus: options.suspended ? "suspended" : "active",
    stop: fact,
    now: new Date(options.now ?? DEMO_NOW),
    district: options.district ?? SOUTH,
    holidays,
  });
}

const unavailable = {
  code: "status_unavailable",
  ticketKind: null,
  escalation: { mode: "required", reason: "data_unavailable" },
};
const dispute = { mode: "if_disputed", reason: "collection_dispute" };

describe("decideCollectionStatus", () => {
  it.each([
    ["pending today before 18:00", stop("pending", "2026-12-02"), "not_yet_due", null, null],
    ["pending on a future date", stop("pending", "2026-12-09"), "not_yet_due", null, null],
    ["delayed", stop("delayed", "2026-12-02", { newDate: "2026-12-03" }), "delayed", null, null],
    ["missed inside the window", stop("missed"), "report_missed", "missed_pickup", null],
    ["not out inside the window", stop("not_out"), "offer_return_trip", "return_trip", null],
    ["blocked inside the window", stop("blocked"), "confirm_access", "missed_pickup", null],
    ["contaminated", stop("contaminated"), "contaminated", null, dispute],
    ["completed", stop("completed"), "completed", null, dispute],
  ])("%s", (_name, fact, code, ticketKind, escalation) => {
    expect(decide(fact)).toMatchObject({ code, ticketKind, escalation });
  });

  it.each([
    ["status unknown", stop("unknown")],
    ["no stop row", null],
    ["pending from yesterday", stop("pending", "2026-12-01")],
  ])("cannot confirm: %s", (_name, fact) => {
    expect(decide(fact)).toMatchObject(unavailable);
  });

  it.each([
    ["pending", stop("pending", "2026-12-02"), "not_yet_due"],
    ["delayed, judged on its new date", stop("delayed", "2026-12-01", { newDate: "2026-12-02" }), "delayed"],
  ])("%s turns unavailable just after 18:00 on the service day", (_name, fact, before) => {
    expect(decide(fact, { now: "2026-12-02T18:00:00.000-06:00" }).code).toBe(before);
    expect(decide(fact, { now: "2026-12-02T18:00:00.001-06:00" })).toMatchObject(unavailable);
  });

  describe.each([
    ["missed", "report_missed"],
    ["not_out", "offer_return_trip"],
    ["blocked", "confirm_access"],
  ] as const)("%s window", (status, openCode) => {
    it.each([
      ["North", NORTH, "2026-11-30"],
      ["South", SOUTH, "2026-12-01"],
    ])("is open at the close and passed 1 ms later (%s)", (_name, district, serviceDate) => {
      const fact = stop(status, serviceDate);
      const atClose = decide(fact, { district, now: "2026-12-02T18:00:00.000-06:00" });
      expect(atClose.code).toBe(openCode);
      expect(atClose.windowClosesAt).toEqual(new Date("2026-12-02T18:00:00-06:00"));

      expect(decide(fact, { district, now: "2026-12-02T18:00:00.001-06:00" })).toMatchObject({
        code: "window_passed",
        ticketKind: null,
        escalation: { mode: "offered", reason: "customer_request" },
        recoveryDate: null,
        feeCents: null,
      });
    });
  });

  it("measures the window from the new date when the stop was moved", () => {
    const moved = stop("missed", "2026-11-30", { newDate: "2026-12-01" });
    expect(decide(moved).code).toBe("report_missed");
  });

  it.each([
    "pending", "completed", "missed", "not_out", "blocked", "contaminated", "delayed", "unknown",
  ] as const)("suspension overrides %s", (status) => {
    expect(decide(stop(status), { suspended: true })).toMatchObject({
      code: "account_suspended",
      ticketKind: null,
      escalation: { mode: "required", reason: "account_suspended" },
    });
  });

  it("suspension applies even with no stop row", () => {
    expect(decide(null, { suspended: true }).code).toBe("account_suspended");
  });

  it.each([
    [DEMO_NOW, "2026-12-01", "2026-12-03"],
    ["2026-12-24T10:00:00-06:00", "2026-12-23", "2026-12-28"],
  ])("offers recovery on the next business day after %s", (now, serviceDate, recoveryDate) => {
    expect(decide(stop("missed", serviceDate), { now, district: NORTH }).recoveryDate).toBe(recoveryDate);
  });

  it("shows the return-trip fee only for a not-out stop", () => {
    expect(decide(stop("not_out")).feeCents).toBe(1500);
    expect(decide(stop("missed")).feeCents).toBeNull();
    expect(decide(stop("blocked")).feeCents).toBeNull();
  });
});
