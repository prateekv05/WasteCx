import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  alertFor,
  createDispatchPort,
  dispatchPortFromEnv,
  type DispatchSource,
  type StopRecord,
} from "./dispatch.ts";

const RANGE = { from: "2026-12-01", to: "2026-12-02" };
const ALERTS = { districtCode: "N", routeCodes: ["N-03"], ...RANGE };

const STOP: StopRecord = {
  serviceKind: "trash",
  routeCode: "N-03",
  serviceDate: "2026-12-01",
  status: "missed",
  newDate: null,
  completedAt: null,
  eta: null,
  driverNote: null,
};

type Behavior = () => Promise<StopRecord[]>;

const ok: Behavior = async () => [STOP];
const reject: Behavior = async () => {
  throw new Error("password=hunter2 connection refused");
};
const throwSync: Behavior = () => {
  throw new Error("boom");
};
const hang: Behavior = () => new Promise<StopRecord[]>(() => {});

/** Runs the behaviors in order and repeats the last one. `startedAt` records each call's time. */
function fakeSource(...behaviors: Behavior[]) {
  const startedAt: number[] = [];
  const source: DispatchSource = {
    stops: () => {
      const behavior = behaviors[Math.min(startedAt.length, behaviors.length - 1)]!;
      startedAt.push(Date.now());
      return behavior();
    },
    alerts: async () => [],
  };
  return { source, startedAt };
}

describe("dispatch port", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("returns the data after one call when the source answers", async () => {
    const { source, startedAt } = fakeSource(ok);

    const result = await createDispatchPort(source).readStops("account-1", RANGE);

    expect(result).toEqual({ status: "ok", data: [STOP] });
    expect(startedAt).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes the account and range to the source", async () => {
    const stops = vi.fn(async () => []);
    const alerts = vi.fn(async () => []);
    const port = createDispatchPort({ stops, alerts });

    await port.readStops("account-1", RANGE);
    await port.readAlerts(ALERTS);

    expect(stops).toHaveBeenCalledWith("account-1", "2026-12-01", "2026-12-02");
    expect(alerts).toHaveBeenCalledWith(ALERTS);
  });

  it("succeeds on the third attempt after two failures", async () => {
    const { source, startedAt } = fakeSource(reject, reject, ok);
    const pending = createDispatchPort(source).readStops("account-1", RANGE);

    await vi.runAllTimersAsync();

    expect(await pending).toEqual({ status: "ok", data: [STOP] });
    expect(startedAt).toHaveLength(3);
  });

  it("gives up as unavailable after three failed attempts", async () => {
    const { source, startedAt } = fakeSource(reject);
    const pending = createDispatchPort(source).readStops("account-1", RANGE);

    await vi.runAllTimersAsync();

    expect(await pending).toEqual({ status: "unavailable" });
    expect(startedAt).toHaveLength(3);
  });

  it("logs the failure once without the error message", async () => {
    const pending = createDispatchPort(fakeSource(reject).source).readStops("account-1", RANGE);

    await vi.runAllTimersAsync();
    await pending;

    expect(console.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("hunter2");
  });

  it("treats a synchronous throw like any other failure", async () => {
    const { source, startedAt } = fakeSource(throwSync);
    const pending = createDispatchPort(source).readStops("account-1", RANGE);

    await vi.runAllTimersAsync();

    expect(await pending).toEqual({ status: "unavailable" });
    expect(startedAt).toHaveLength(3);
  });

  it("times out each attempt after 5 seconds, 15.6 seconds in all", async () => {
    const { source, startedAt } = fakeSource(hang);
    let result: unknown = "still pending";
    void createDispatchPort(source)
      .readStops("account-1", RANGE)
      .then((r) => (result = r));

    await vi.advanceTimersByTimeAsync(15_599);
    expect(result).toBe("still pending");

    await vi.advanceTimersByTimeAsync(1);
    expect(result).toEqual({ status: "unavailable" });
    expect(startedAt).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits 200 ms before the second attempt and 400 ms before the third", async () => {
    const { source, startedAt } = fakeSource(reject);
    const pending = createDispatchPort(source).readStops("account-1", RANGE);

    await vi.runAllTimersAsync();
    await pending;

    expect(startedAt).toEqual([0, 200, 600]);
  });

  it("is unavailable without calling the source when forced to fail", async () => {
    const { source, startedAt } = fakeSource(ok);
    const alerts = vi.spyOn(source, "alerts");
    const port = createDispatchPort(source, { fail: true });

    expect(await port.readStops("account-1", RANGE)).toEqual({ status: "unavailable" });
    expect(await port.readAlerts(ALERTS)).toEqual({ status: "unavailable" });
    expect(startedAt).toHaveLength(0);
    expect(alerts).not.toHaveBeenCalled();
  });

  it("reads DISPATCH_FAIL from the environment without touching the database", async () => {
    // Not a usable connection string: any attempt to connect would throw and be logged.
    const port = dispatchPortFromEnv("not-a-database-url", { DISPATCH_FAIL: "1" });

    expect(await port.readStops("account-1", RANGE)).toEqual({ status: "unavailable" });
    expect(await port.readAlerts(ALERTS)).toEqual({ status: "unavailable" });
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("alertFor", () => {
  const moved = { ...STOP, status: "delayed" as const, serviceDate: "2026-12-02", newDate: "2026-12-03" };
  const alert = { routeCode: "N-03", startsOn: "2026-12-02", endsOn: "2026-12-03", message: "Ice" };

  it.each([
    ["the stop's route", alert, "Ice"],
    ["the whole district", { ...alert, routeCode: null }, "Ice"],
    ["another route", { ...alert, routeCode: "N-04" }, null],
    ["earlier days only", { ...alert, startsOn: "2026-11-30", endsOn: "2026-12-01" }, null],
    ["later days only", { ...alert, startsOn: "2026-12-04", endsOn: "2026-12-05" }, null],
  ])("matches an alert for %s", (_name, candidate, expected) => {
    expect(alertFor([candidate], moved)).toBe(expected);
  });
});
