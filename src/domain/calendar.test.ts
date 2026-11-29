import { describe, expect, it } from "vitest";
import {
  addDays,
  isBusinessDay,
  isoWeekday,
  nextBusinessDay,
  shiftForHolidays,
  shiftingHoliday,
} from "./calendar";

const thanksgiving = ["2026-11-26"]; // Thursday
const christmas = ["2026-12-25"]; // Friday

describe("addDays / isoWeekday", () => {
  it("crosses months and the DST change", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("numbers Monday 1 and Sunday 7", () => {
    expect(isoWeekday("2026-11-30")).toBe(1);
    expect(isoWeekday("2026-12-06")).toBe(7);
  });
  it("rejects impossible dates", () => {
    expect(() => addDays("2026-02-30", 1)).toThrow();
    expect(() => isoWeekday("12/01/2026")).toThrow();
  });
});

describe("shiftForHolidays", () => {
  it.each([
    ["before the holiday", "2026-11-25", thanksgiving, "2026-11-25"],
    ["on the holiday", "2026-11-26", thanksgiving, "2026-11-27"],
    ["Friday to Saturday", "2026-11-27", thanksgiving, "2026-11-28"],
    ["Saturday to next Monday", "2026-11-28", thanksgiving, "2026-11-30"],
    ["week after is unaffected", "2026-11-30", thanksgiving, "2026-11-30"],
    ["Christmas Friday", "2026-12-25", christmas, "2026-12-26"],
    ["Christmas week, day before", "2026-12-24", christmas, "2026-12-24"],
    ["Christmas-week Saturday", "2026-12-26", christmas, "2026-12-28"],
    ["weekend holiday", "2026-07-02", ["2026-07-04"], "2026-07-02"],
    ["weekend holiday, same day", "2026-07-04", ["2026-07-04"], "2026-07-04"],
    ["no holidays", "2026-12-25", [], "2026-12-25"],
  ])("%s", (_name, date, holidays, expected) => {
    expect(shiftForHolidays(date, holidays)).toBe(expected);
  });
});

describe("business days", () => {
  const holidays = ["2026-11-26", "2026-12-25"];

  it.each([
    ["a normal weekday", "2026-12-24", true],
    ["a weekday holiday", "2026-12-25", false],
    ["Saturday", "2026-12-26", false],
    ["Sunday", "2026-12-27", false],
  ])("isBusinessDay: %s", (_name, date, expected) => {
    expect(isBusinessDay(date, holidays)).toBe(expected);
  });

  it.each([
    ["the following weekday", "2026-12-02", "2026-12-03"],
    ["over a holiday and a weekend", "2026-12-24", "2026-12-28"],
    ["from a Saturday", "2026-12-05", "2026-12-07"],
    ["over Thanksgiving", "2026-11-25", "2026-11-27"],
  ])("nextBusinessDay: %s", (_name, after, expected) => {
    expect(nextBusinessDay(after, holidays)).toBe(expected);
  });
});

describe("shiftingHoliday", () => {
  const holidays = ["2026-11-26", "2026-12-25"];

  it.each([
    ["the holiday itself", "2026-11-26", "2026-11-26"],
    ["later in the same week", "2026-11-28", "2026-11-26"],
    ["Christmas Friday", "2026-12-25", "2026-12-25"],
    ["earlier in the week", "2026-11-25", undefined],
    ["the week after", "2026-12-03", undefined],
  ])("names the holiday behind a shift: %s", (_name, date, expected) => {
    expect(shiftingHoliday(date, holidays)).toBe(expected);
  });
});
