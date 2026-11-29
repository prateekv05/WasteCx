import { TZDate } from "@date-fns/tz";
import { parseClockEnv } from "./env.ts";

/**
 * Two clocks (docs/DECISIONS.md D003):
 * - business time: what "now" means for schedules, statuses and report windows.
 *   Frozen at DEMO_NOW when set, so every serverless instance and eval run sees
 *   the same demo moment. Falls back to real time when DEMO_NOW is unset.
 * - system time: real wall time for pending-action expiry, rate limits and retention,
 *   which must keep moving even while the demo moment is frozen.
 *
 * This is the only module allowed to read the real clock. Domain code receives instants.
 */

/** Both fictional districts use this zone today; districts.timezone stays authoritative. */
export const DEFAULT_DISTRICT_TIMEZONE = "America/Chicago";

export type Clock = {
  businessNow(): Date;
  systemNow(): Date;
  isDemo: boolean;
};

export function createClock(options: {
  demoNow?: string;
  realNow?: () => Date;
}): Clock {
  const realNow = options.realNow ?? (() => new Date());
  const frozen = options.demoNow ? new Date(options.demoNow) : undefined;
  if (frozen && Number.isNaN(frozen.getTime())) {
    throw new Error("DEMO_NOW is not a valid date-time");
  }
  return {
    businessNow: () => (frozen ? new Date(frozen.getTime()) : realNow()),
    systemNow: realNow,
    isDemo: frozen !== undefined,
  };
}

let defaultClock: Clock | undefined;

function clock(): Clock {
  defaultClock ??= createClock({ demoNow: parseClockEnv(process.env).DEMO_NOW });
  return defaultClock;
}

export const businessNow = (): Date => clock().businessNow();
export const systemNow = (): Date => clock().systemNow();

/** ISO weekday in the given zone: 1 = Monday ... 7 = Sunday (matches services.weekdays). */
export function isoWeekdayIn(instant: Date, timeZone: string): number {
  const day = new TZDate(instant.getTime(), timeZone).getDay();
  return day === 0 ? 7 : day;
}

/** District-local calendar date as "YYYY-MM-DD". */
export function localDateIn(instant: Date, timeZone: string): string {
  const d = new TZDate(instant.getTime(), timeZone);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** The instant of a district-local wall time, e.g. ("2026-12-01", "18:00"). DST-safe. */
export function instantAt(localDate: string, localTime: string, timeZone: string): Date {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(localTime);
  if (!dateMatch || !timeMatch) {
    throw new Error(`Expected YYYY-MM-DD and HH:mm, got "${localDate}" "${localTime}"`);
  }
  const [, y, mo, d] = dateMatch.map(Number) as [number, number, number, number];
  const [, h, mi] = timeMatch.map(Number) as [number, number, number];
  const tzDate = new TZDate(y, mo - 1, d, h, mi, timeZone);
  return new Date(tzDate.getTime());
}
