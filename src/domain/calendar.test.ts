import { describe, expect, it } from "vitest";
import { addDays, isoWeekday, shiftForHolidays } from "./calendar";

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
