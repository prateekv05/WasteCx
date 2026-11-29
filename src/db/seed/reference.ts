import type { districts, holidays, routes, serviceAlerts } from "../schema.ts";
import { DEFAULT_DISTRICT_TIMEZONE, instantAt } from "../../lib/clock.ts";
import { seedId } from "./random.ts";

/** The moment the whole dataset describes (docs/SEED_DATA.md). */
export const SEED_NOW = "2026-12-02T14:00:00-06:00";
export const SEED_TODAY = "2026-12-02";
/** Eight weeks of stops ending today. */
export const SEED_START = "2026-10-07";
/** Suspended accounts have no stops after this date. */
export const SUSPENDED_AFTER = "2026-11-17";
/** Row timestamp for data that exists "from the start". */
export const SEED_CREATED_AT = new Date("2026-08-01T12:00:00Z");

export const HOLIDAY_DATES = ["2026-11-26", "2026-12-25"];

export const at = (date: string, time: string): Date =>
  instantAt(date, time, DEFAULT_DISTRICT_TIMEZONE);

export type DistrictCode = "N" | "S";
export const DISTRICT_CODES: readonly DistrictCode[] = ["N", "S"];

const base = {
  timezone: DEFAULT_DISTRICT_TIMEZONE,
  returnTripFeeCents: 1500,
  createdAt: SEED_CREATED_AT,
};
export const DISTRICTS: (typeof districts.$inferInsert)[] = [
  { ...base, code: "N", name: "North", reportWindowHours: 48, setoutTime: "06:00:00", bulkFreeItems: 2, bulkItemFeeCents: 2000 },
  { ...base, code: "S", name: "South", reportWindowHours: 24, setoutTime: "07:00:00", bulkFreeItems: 0, bulkItemFeeCents: 2500 },
];

export const ROUTES: (typeof routes.$inferInsert & { code: string })[] = DISTRICT_CODES.flatMap(
  (d) =>
    [1, 2, 3, 4, 5, 6].map((n) => {
      const code = `${d}-0${n}`;
      return { id: seedId(`route:${code}`), code, districtCode: d, createdAt: SEED_CREATED_AT };
    }),
);

export const HOLIDAYS: (typeof holidays.$inferInsert)[] = DISTRICT_CODES.flatMap((d) =>
  HOLIDAY_DATES.map((date, i) => ({
    id: seedId(`holiday:${d}:${date}`),
    districtCode: d,
    date,
    name: i === 0 ? "Thanksgiving" : "Christmas",
    createdAt: SEED_CREATED_AT,
  })),
);

/** D025: one route only. A district-wide alert would contradict GD-1001's ETA of 15:30. */
export const ICE_ROUTE = "N-03";
export const ICE_NEW_DATE = "2026-12-03";
export const SERVICE_ALERTS: (typeof serviceAlerts.$inferInsert)[] = [
  {
    id: seedId("alert:ice"),
    districtCode: "N",
    routeCode: ICE_ROUTE,
    startsOn: SEED_TODAY,
    endsOn: ICE_NEW_DATE,
    message:
      "Icy roads on route N-03: pickups scheduled for Wednesday, December 2 move to Thursday, December 3.",
    createdAt: at(SEED_TODAY, "05:30"),
  },
];
