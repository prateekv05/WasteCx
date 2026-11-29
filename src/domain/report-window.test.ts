import { describe, expect, it } from "vitest";
import { isWithinReportWindow, reportWindowCloses } from "./report-window";

const TZ = "America/Chicago";
const DEMO_NOW = new Date("2026-12-02T14:00:00-06:00");
const plus1ms = (d: Date) => new Date(d.getTime() + 1);

describe("report window", () => {
  it.each([
    ["North, 48 h after Monday", "2026-11-30", 48],
    ["South, 24 h after Tuesday", "2026-12-01", 24],
  ])("%s closes Wednesday 18:00, inclusive", (_name, serviceDate, hours) => {
    const closes = reportWindowCloses(serviceDate, hours, TZ);
    expect(closes).toEqual(new Date("2026-12-02T18:00:00-06:00"));
    expect(isWithinReportWindow(closes, closes)).toBe(true);
    expect(isWithinReportWindow(plus1ms(closes), closes)).toBe(false);
  });

  it("counts elapsed hours across the end of daylight saving time", () => {
    expect(reportWindowCloses("2026-10-31", 48, TZ).toISOString()).toBe("2026-11-02T23:00:00.000Z");
  });

  it("has closed for a South Monday stop by the demo moment", () => {
    expect(isWithinReportWindow(DEMO_NOW, reportWindowCloses("2026-11-30", 24, TZ))).toBe(false);
  });
});
