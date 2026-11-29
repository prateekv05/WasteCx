/** Pickup dates from service weekdays, the holiday shift and stop-level changes. Pure. */
import { addDays, isoWeekday, shiftForHolidays } from "./calendar.ts";

export type ServiceKind = "trash" | "recycling";

export type StopStatus =
  | "pending"
  | "completed"
  | "missed"
  | "not_out"
  | "blocked"
  | "contaminated"
  | "delayed"
  | "unknown";

/** What dispatch recorded about one pickup. `serviceDate` already includes the holiday shift. */
export type StopFact = {
  serviceKind: ServiceKind;
  serviceDate: string;
  status: StopStatus;
  newDate: string | null;
  completedAt: Date | null;
  eta: Date | null;
  driverNote: string | null;
};

export type ScheduledService = { kind: ServiceKind; weekdays: readonly number[] };

export type Pickup = {
  date: string;
  /** The weekday-rule date before any holiday shift or delay. */
  scheduledDate: string;
  kind: ServiceKind;
  movedBy: "holiday" | "delay" | null;
};

export type ScheduleInput = {
  services: readonly ScheduledService[];
  holidays: readonly string[];
  stops: readonly StopFact[];
};

/** How far back a rule date can lie and still be moved into the requested range. */
const LOOKBACK_DAYS = 14;
const NEXT_PICKUP_HORIZON_DAYS = 35;

type Planned = Pickup & { completed: boolean };

function plan({ services, holidays, stops, from, days }: ScheduleInput & { from: string; days: number }): Planned[] {
  const to = addDays(from, days);
  const byKey = new Map<string, Planned>();
  for (let nominal = addDays(from, -LOOKBACK_DAYS); nominal <= to; nominal = addDays(nominal, 1)) {
    for (const { kind, weekdays } of services) {
      if (!weekdays.includes(isoWeekday(nominal))) continue;
      const shifted = shiftForHolidays(nominal, holidays);
      const stop = stops.find((s) => s.serviceKind === kind && s.serviceDate === shifted);
      const date = stop?.newDate ?? shifted;
      if (date < from || date > to) continue;
      const movedBy = stop?.newDate ? "delay" : shifted === nominal ? null : "holiday";
      // A shifted Saturday can land on a Monday pickup; the later rule date describes that day.
      byKey.set(`${kind}:${date}`, {
        kind,
        date,
        scheduledDate: nominal,
        movedBy,
        completed: stop?.status === "completed",
      });
    }
  }
  return [...byKey.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind),
  );
}

const toPickup = ({ kind, date, scheduledDate, movedBy }: Planned): Pickup => ({
  kind,
  date,
  scheduledDate,
  movedBy,
});

/** Every pickup from `from` through `from + days`, inclusive. */
export function upcomingPickups(input: ScheduleInput & { from: string; days: number }): Pickup[] {
  return plan(input).map(toPickup);
}

/** Every pickup on the earliest date on or after today. Today counts until it is completed. */
export function nextPickups(input: ScheduleInput & { today: string }): Pickup[] {
  const open = plan({ ...input, from: input.today, days: NEXT_PICKUP_HORIZON_DAYS }).filter(
    (p) => !(p.date === input.today && p.completed),
  );
  return open.filter((p) => p.date === open[0]?.date).map(toPickup);
}
