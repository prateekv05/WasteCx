import { describe, expect, it } from "vitest";
import {
  defaultStatusDate,
  nextPickups,
  stopsOnDay,
  upcomingPickups,
  type StopFact,
  type StopStatus,
} from "./schedule";

const holidays = ["2026-11-26", "2026-12-25"]; // Thanksgiving (Thu), Christmas (Fri)

const trash = (...weekdays: number[]) => [{ kind: "trash" as const, weekdays }];

function stop(serviceDate: string, status: StopStatus, extra: Partial<StopFact> = {}): StopFact {
  return {
    serviceKind: "trash",
    serviceDate,
    status,
    newDate: null,
    completedAt: null,
    eta: null,
    driverNote: null,
    ...extra,
  };
}

describe("nextPickups", () => {
  it.each([
    ["pending today counts", [3], "2026-12-02", [stop("2026-12-02", "pending")], "2026-12-02", "2026-12-02", null],
    ["completed today is skipped", [3], "2026-12-02", [stop("2026-12-02", "completed")], "2026-12-09", "2026-12-09", null],
    ["not out today still counts", [3], "2026-12-02", [stop("2026-12-02", "not_out")], "2026-12-02", "2026-12-02", null],
    ["delayed moves to the new date", [3], "2026-12-02", [stop("2026-12-02", "delayed", { newDate: "2026-12-03" })], "2026-12-03", "2026-12-02", "delay"],
    ["delayed stop seen on its new date", [3], "2026-12-03", [stop("2026-12-02", "delayed", { newDate: "2026-12-03" })], "2026-12-03", "2026-12-02", "delay"],
    ["next Tuesday", [2], "2026-12-02", [], "2026-12-08", "2026-12-08", null],
    ["next Friday", [5], "2026-12-02", [], "2026-12-04", "2026-12-04", null],
    ["commercial Monday and Thursday", [1, 4], "2026-12-02", [], "2026-12-03", "2026-12-03", null],
    ["Christmas Friday moves to Saturday", [5], "2026-12-19", [], "2026-12-26", "2026-12-25", "holiday"],
    ["the shifted day itself", [5], "2026-12-26", [], "2026-12-26", "2026-12-25", "holiday"],
    ["Christmas-week Wednesday is unchanged", [3], "2026-12-21", [], "2026-12-23", "2026-12-23", null],
    ["Christmas-week Thursday is unchanged", [4], "2026-12-21", [], "2026-12-24", "2026-12-24", null],
    ["Christmas-week Saturday moves to Monday", [6], "2026-12-24", [], "2026-12-28", "2026-12-26", "holiday"],
    ["Thanksgiving moves to Friday", [4], "2026-11-26", [], "2026-11-27", "2026-11-26", "holiday"],
  ] as const)("%s", (_name, weekdays, today, stops, date, scheduledDate, movedBy) => {
    expect(
      nextPickups({ services: trash(...weekdays), holidays, stops: [...stops], today }),
    ).toEqual([{ kind: "trash", date, scheduledDate, movedBy }]);
  });

  it("returns only the service still due today", () => {
    const services = [
      { kind: "trash" as const, weekdays: [3] },
      { kind: "recycling" as const, weekdays: [3] },
    ];
    expect(
      nextPickups({
        services,
        holidays,
        stops: [stop("2026-12-02", "completed")],
        today: "2026-12-02",
      }),
    ).toEqual([
      { kind: "recycling", date: "2026-12-02", scheduledDate: "2026-12-02", movedBy: null },
    ]);
  });

  it("returns every service on the earliest date", () => {
    const services = [
      { kind: "trash" as const, weekdays: [3] },
      { kind: "recycling" as const, weekdays: [3] },
    ];
    expect(
      nextPickups({ services, holidays, stops: [], today: "2026-12-02" }).map((p) => p.kind),
    ).toEqual(["recycling", "trash"]);
  });

  it("returns nothing without services", () => {
    expect(nextPickups({ services: [], holidays, stops: [], today: "2026-12-02" })).toEqual([]);
  });
});

describe("upcomingPickups", () => {
  it("lists dates in the inclusive range, sorted", () => {
    expect(
      upcomingPickups({
        services: trash(5),
        holidays,
        stops: [],
        from: "2026-12-04",
        days: 22,
      }).map((p) => p.date),
    ).toEqual(["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-26"]);
  });
});

it("lists one pickup when a shifted Saturday lands on a Monday pickup", () => {
  expect(
    upcomingPickups({
      services: trash(1, 6),
      holidays,
      stops: [],
      from: "2026-12-28",
      days: 0,
    }),
  ).toEqual([{ kind: "trash", date: "2026-12-28", scheduledDate: "2026-12-28", movedBy: null }]);
});

describe("defaultStatusDate", () => {
  const today = "2026-12-02"; // Wednesday

  it.each([
    ["today when it is a pickup day", [3], [], "2026-12-02"],
    ["today when today's stop was delayed away", [3], [stop("2026-12-02", "delayed", { newDate: "2026-12-03" })], "2026-12-02"],
    ["today when a delayed stop lands today", [2], [stop("2026-12-01", "delayed", { newDate: "2026-12-02" })], "2026-12-02"],
    ["the most recent past stop", [2], [stop("2026-11-24", "completed"), stop("2026-12-01", "missed")], "2026-12-01"],
    ["the day a past stop was moved to", [5], [stop("2026-11-27", "delayed", { newDate: "2026-11-30" })], "2026-11-30"],
    ["a past stop still moving ahead", [2], [stop("2026-12-01", "delayed", { newDate: "2026-12-03" })], "2026-12-01"],
    ["today when there is no history", [2], [], "2026-12-02"],
  ])("picks %s", (_name, weekdays, stops, expected) => {
    expect(defaultStatusDate({ services: trash(...weekdays), holidays, stops, today })).toBe(expected);
  });
});

describe("stopsOnDay", () => {
  const today = "2026-12-02";
  const both = [
    { kind: "trash" as const, weekdays: [3] },
    { kind: "recycling" as const, weekdays: [3] },
  ];

  it("returns the recorded stop for the day", () => {
    const missed = stop("2026-12-02", "missed");
    expect(
      stopsOnDay({ services: trash(3), holidays, stops: [missed], date: today, today }),
    ).toEqual([{ kind: "trash", serviceDate: today, recorded: missed, facts: missed }]);
  });

  it.each([
    ["its original date", "2026-12-02"],
    ["its new date", "2026-12-03"],
  ])("finds a moved stop by %s, once", (_name, date) => {
    const delayed = stop("2026-12-02", "delayed", { newDate: "2026-12-03" });
    expect(
      stopsOnDay({ services: trash(3), holidays, stops: [delayed], date, today }),
    ).toEqual([{ kind: "trash", serviceDate: "2026-12-02", recorded: delayed, facts: delayed }]);
  });

  it("assumes a future pickup with no row is pending", () => {
    expect(
      stopsOnDay({ services: trash(3), holidays, stops: [], date: "2026-12-09", today }),
    ).toEqual([
      {
        kind: "trash",
        serviceDate: "2026-12-09",
        recorded: null,
        facts: stop("2026-12-09", "pending"),
      },
    ]);
  });

  it.each([
    ["today", "2026-12-02"],
    ["a past day", "2026-11-18"],
  ])("knows nothing about %s with no row", (_name, date) => {
    expect(stopsOnDay({ services: trash(3), holidays, stops: [], date, today })).toEqual([
      { kind: "trash", serviceDate: date, recorded: null, facts: null },
    ]);
  });

  it("reports a service with no row beside one that has a row", () => {
    const done = stop("2026-12-02", "completed");
    const day = stopsOnDay({ services: both, holidays, stops: [done], date: today, today });
    expect(day.map((s) => [s.kind, s.recorded?.status ?? null])).toEqual([
      ["recycling", null],
      ["trash", "completed"],
    ]);
  });

  it("is empty when nothing is scheduled or recorded", () => {
    expect(
      stopsOnDay({ services: trash(3), holidays, stops: [], date: "2026-12-04", today }),
    ).toEqual([]);
  });
});
