import { describe, expect, it } from "vitest";
import { nextPickups, upcomingPickups, type StopFact, type StopStatus } from "./schedule";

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
