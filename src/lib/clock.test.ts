import { describe, expect, it } from "vitest";
import {
  DEFAULT_DISTRICT_TIMEZONE as TZ,
  createClock,
  instantAt,
  isoWeekdayIn,
  localDateIn,
} from "./clock";

const DEMO_NOW = "2026-12-02T14:00:00-06:00";

describe("createClock", () => {
  it("freezes business time at DEMO_NOW while system time keeps moving", () => {
    let real = Date.parse("2030-01-01T00:00:00Z");
    const clock = createClock({ demoNow: DEMO_NOW, realNow: () => new Date(real) });

    expect(clock.businessNow().toISOString()).toBe("2026-12-02T20:00:00.000Z");
    expect(clock.isDemo).toBe(true);

    real += 10 * 60_000;
    expect(clock.businessNow().toISOString()).toBe("2026-12-02T20:00:00.000Z");
    expect(clock.systemNow().toISOString()).toBe("2030-01-01T00:10:00.000Z");
  });

  it("returns a fresh Date so callers cannot mutate the frozen instant", () => {
    const clock = createClock({ demoNow: DEMO_NOW });
    clock.businessNow().setFullYear(1999);
    expect(clock.businessNow().toISOString()).toBe("2026-12-02T20:00:00.000Z");
  });

  it("uses real time for both clocks when DEMO_NOW is unset", () => {
    const fixed = new Date("2031-05-05T05:05:05Z");
    const clock = createClock({ realNow: () => fixed });
    expect(clock.businessNow()).toEqual(fixed);
    expect(clock.isDemo).toBe(false);
  });

  it("rejects an invalid DEMO_NOW", () => {
    expect(() => createClock({ demoNow: "not a date" })).toThrow(/DEMO_NOW/);
  });
});

describe("district-local helpers", () => {
  it("DEMO_NOW is a Wednesday, December 2 in the district", () => {
    const now = new Date(DEMO_NOW);
    expect(isoWeekdayIn(now, TZ)).toBe(3);
    expect(localDateIn(now, TZ)).toBe("2026-12-02");
  });

  it("uses the district date, not the UTC date, late in the evening", () => {
    const lateTuesdayLocal = new Date("2026-12-02T05:30:00Z"); // 23:30 Dec 1 in Chicago
    expect(localDateIn(lateTuesdayLocal, TZ)).toBe("2026-12-01");
    expect(isoWeekdayIn(lateTuesdayLocal, TZ)).toBe(2);
  });

  it("maps Sunday to 7", () => {
    expect(isoWeekdayIn(new Date("2026-12-06T18:00:00Z"), TZ)).toBe(7);
  });

  it("resolves a local wall time to an instant (CST, UTC-6)", () => {
    // Missed-pickup window starts at 18:00 on the service day.
    expect(instantAt("2026-12-01", "18:00", TZ).toISOString()).toBe("2026-12-02T00:00:00.000Z");
  });

  it("handles daylight saving time (CDT, UTC-5)", () => {
    expect(instantAt("2026-03-09", "18:00", TZ).toISOString()).toBe("2026-03-09T23:00:00.000Z");
  });

  it("rejects malformed input", () => {
    expect(() => instantAt("12/01/2026", "18:00", TZ)).toThrow();
    expect(() => instantAt("2026-12-01", "6pm", TZ)).toThrow();
  });
});
