/** docs/BUSINESS_RULES.md "Report window". Pure: callers pass the instant to compare. */
import { instantAt } from "../lib/clock.ts";

const MS_PER_HOUR = 3_600_000;

/** 18:00 district time on the service day plus the district's hours, as elapsed hours. */
export function reportWindowCloses(serviceDate: string, windowHours: number, timeZone: string): Date {
  const opens = instantAt(serviceDate, "18:00", timeZone);
  return new Date(opens.getTime() + windowHours * MS_PER_HOUR);
}

/** The closing instant itself still counts. */
export function isWithinReportWindow(now: Date, closes: Date): boolean {
  return now.getTime() <= closes.getTime();
}
