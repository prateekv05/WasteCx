import { addDays } from "../domain/calendar.ts";
import { decideCollectionStatus, type CollectionDecision } from "../domain/collection-status.ts";
import {
  defaultStatusDate,
  stopsOnDay,
  type DayStop,
  type ServiceKind,
  type StopStatus,
} from "../domain/schedule.ts";
import { localDateIn } from "../lib/clock.ts";
import type { Session } from "../lib/session.ts";
import { loadAccountContext } from "./account.ts";
import type { ServiceDeps, ServiceResult } from "./context.ts";
import { alertFor, type DispatchAlert, type StopRecord } from "./dispatch.ts";

/** Eight weeks, matching the stop history dispatch keeps. */
const HISTORY_DAYS = 56;
const DAYS_BACK = 14;

export type StopReport = {
  service: ServiceKind;
  serviceDate: string;
  newDate: string | null;
  status: StopStatus | null;
  completedAt: string | null;
  eta: string | null;
  driverNote: string | null;
  alertMessage: string | null;
  decision: Omit<CollectionDecision, "windowClosesAt"> & { windowClosesAt: string | null };
};

export type CollectionStatus = {
  date: string;
  asOf: string;
  noPickup: boolean;
  stops: StopReport[];
};

export async function getCollectionStatus(
  session: Session,
  deps: ServiceDeps,
  input: { date?: string },
): Promise<ServiceResult<CollectionStatus>> {
  const { account, district, services, holidays } = await loadAccountContext(session, deps);
  const now = deps.clock.businessNow();
  const today = localDateIn(now, district.timezone);
  const holidayDates = holidays.map((h) => h.date);

  const report = (
    day: DayStop<StopRecord>,
    alerts: readonly DispatchAlert[],
  ): StopReport => {
    const { recorded } = day;
    const decision = decideCollectionStatus({
      accountStatus: account.status,
      stop: day.facts,
      now,
      district: {
        timeZone: district.timezone,
        reportWindowHours: district.reportWindowHours,
        returnTripFeeCents: district.returnTripFeeCents,
      },
      holidays: holidayDates,
    });
    return {
      service: day.kind,
      serviceDate: day.serviceDate,
      newDate: recorded?.newDate ?? null,
      status: recorded?.status ?? null,
      completedAt: recorded?.completedAt?.toISOString() ?? null,
      eta: recorded?.eta?.toISOString() ?? null,
      driverNote: recorded?.driverNote ?? null,
      alertMessage: recorded?.newDate ? alertFor(alerts, recorded) : null,
      decision: { ...decision, windowClosesAt: decision.windowClosesAt?.toISOString() ?? null },
    };
  };

  const ok = (date: string, stops: StopReport[]): ServiceResult<CollectionStatus> => ({
    status: "ok",
    data: { date, asOf: now.toISOString(), noPickup: stops.length === 0, stops },
  });

  // Suspension is the first matching rule, so it is the answer even with no stop to describe.
  const onHold = (date: string) =>
    ok(
      date,
      services.map((s) =>
        report({ kind: s.kind, serviceDate: date, recorded: null, facts: null }, []),
      ),
    );

  const range = input.date
    ? { from: addDays(input.date, -DAYS_BACK), to: input.date }
    : { from: addDays(today, -HISTORY_DAYS), to: today };
  const stops = await deps.dispatch.readStops(account.id, range);

  if (stops.status === "unavailable") {
    // Suspension is known without dispatch, and it decides the answer on its own.
    if (account.status !== "suspended") return { status: "unavailable" };
    return onHold(input.date ?? today);
  }

  const rules = { services, holidays: holidayDates, stops: stops.data };
  const date = input.date ?? defaultStatusDate({ ...rules, today });
  const day = stopsOnDay({ ...rules, date, today });
  if (account.status === "suspended" && day.length === 0) return onHold(date);

  // Alerts only add the explanation for a moved stop; the status stands without them.
  let alerts: DispatchAlert[] = [];
  const moved = day.flatMap((d) => (d.recorded?.newDate ? d.recorded : []));
  if (moved.length > 0) {
    const read = await deps.dispatch.readAlerts({
      districtCode: district.code,
      routeCodes: [...new Set(moved.map((s) => s.routeCode))],
      from: moved.map((s) => s.serviceDate).sort()[0]!,
      to: moved.map((s) => s.newDate!).sort().at(-1)!,
    });
    if (read.status === "ok") alerts = read.data;
  }

  return ok(date, day.map((d) => report(d, alerts)));
}
