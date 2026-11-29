import { addDays, shiftingHoliday } from "../domain/calendar.ts";
import { nextPickups, upcomingPickups, type Pickup, type ServiceKind } from "../domain/schedule.ts";
import { localDateIn } from "../lib/clock.ts";
import type { Session } from "../lib/session.ts";
import { loadAccountContext } from "./account.ts";
import type { ServiceDeps, ServiceResult } from "./context.ts";
import { alertFor, type DispatchAlert, type StopRecord } from "./dispatch.ts";

const DAYS_AHEAD = 35;
/** A pickup scheduled this long ago can still have been moved to today or later. */
const DAYS_BACK = 14;

export type SchedulePickup = {
  date: string;
  scheduledDate: string;
  service: ServiceKind;
  movedBy: Pickup["movedBy"];
  reason: string | null;
  eta: string | null;
};

export type Schedule = {
  asOfDate: string;
  setoutTime: string;
  onHold: boolean;
  nextDate: string | null;
  pickups: SchedulePickup[];
};

export async function getSchedule(
  session: Session,
  deps: ServiceDeps,
  input: { service?: ServiceKind },
): Promise<ServiceResult<Schedule>> {
  const { account, district, services, holidays } = await loadAccountContext(session, deps);
  const today = localDateIn(deps.clock.businessNow(), district.timezone);
  const base = { asOfDate: today, setoutTime: district.setoutTime.slice(0, 5) };
  if (account.status === "suspended") {
    return { status: "ok", data: { ...base, onHold: true, nextDate: null, pickups: [] } };
  }

  const to = addDays(today, DAYS_AHEAD);
  const stops = await deps.dispatch.readStops(account.id, { from: addDays(today, -DAYS_BACK), to });
  if (stops.status === "unavailable") return { status: "unavailable" };

  const rules = {
    services: services.filter((s) => !input.service || s.kind === input.service),
    holidays: holidays.map((h) => h.date),
    stops: stops.data.filter((s) => !input.service || s.serviceKind === input.service),
  };
  const planned = upcomingPickups({ ...rules, from: today, days: DAYS_AHEAD });
  const stopFor = (p: Pickup): StopRecord | undefined =>
    rules.stops.find((s) => s.serviceKind === p.kind && (s.newDate ?? s.serviceDate) === p.date);

  // Alerts only explain delays, so a failed read falls back to a plain "Delayed".
  let alerts: DispatchAlert[] = [];
  const delayed = planned.flatMap((p) => (p.movedBy === "delay" ? (stopFor(p) ?? []) : []));
  if (delayed.length > 0) {
    const read = await deps.dispatch.readAlerts({
      districtCode: district.code,
      routeCodes: [...new Set(delayed.map((s) => s.routeCode))],
      from: delayed.map((s) => s.serviceDate).sort()[0]!,
      to,
    });
    if (read.status === "ok") alerts = read.data;
  }

  const reasonFor = (p: Pickup, stop: StopRecord | undefined): string | null => {
    if (p.movedBy === "delay") return (stop && alertFor(alerts, stop)) ?? "Delayed";
    if (p.movedBy !== "holiday") return null;
    const date = shiftingHoliday(p.scheduledDate, rules.holidays);
    return holidays.find((h) => h.date === date)?.name ?? null;
  };

  return {
    status: "ok",
    data: {
      ...base,
      onHold: false,
      nextDate: nextPickups({ ...rules, today })[0]?.date ?? null,
      pickups: planned.map((p) => {
        const stop = stopFor(p);
        const due = stop?.status === "pending" || stop?.status === "delayed";
        return {
          date: p.date,
          scheduledDate: p.scheduledDate,
          service: p.kind,
          movedBy: p.movedBy,
          reason: reasonFor(p, stop),
          eta: due ? (stop.eta?.toISOString() ?? null) : null,
        };
      }),
    },
  };
}
