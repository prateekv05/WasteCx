import type {
  accounts,
  collectionStops,
  invoiceLines,
  invoices,
  services,
} from "../schema.ts";
import { addDays, isoWeekday, shiftForHolidays } from "../../domain/calendar.ts";
import { seedId } from "./random.ts";
import {
  at,
  HOLIDAY_DATES,
  SEED_CREATED_AT,
  SEED_START,
  SEED_TODAY,
  SUSPENDED_AFTER,
  type DistrictCode,
} from "./reference.ts";

export type AccountRow = typeof accounts.$inferInsert & { id: string };
export type ServiceRow = typeof services.$inferInsert;
export type StopRow = typeof collectionStops.$inferInsert & { id: string };
export type InvoiceRow = typeof invoices.$inferInsert & { id: string };
export type InvoiceLineRow = typeof invoiceLines.$inferInsert;

/** Stop fields a caller may decide; identity and dates come from the schedule. */
export type StopOutcome = Pick<StopRow, "status"> &
  Partial<Pick<StopRow, "completedAt" | "eta" | "newDate" | "driverNote">>;

export type ServiceSpec = {
  kind: "trash" | "recycling";
  weekdays: number[];
  monthlyCents: number;
};

export type InvoiceSpec = {
  /** "2026-11" */
  month: string;
  status: "open" | "paid" | "overdue";
  extras?: { description: string; amountCents: number; kind: "extra_pickup" | "late_fee" }[];
};

export type AccountSpec = {
  accountNo: string;
  name: string;
  type: "residential" | "commercial";
  district: DistrictCode;
  address: string;
  route: string;
  suspended?: boolean;
  services: ServiceSpec[];
  invoices: InvoiceSpec[];
  outcome: (kind: ServiceSpec["kind"], date: string) => StopOutcome;
};

export type AccountBundle = {
  account: AccountRow;
  services: ServiceRow[];
  stops: StopRow[];
  invoices: InvoiceRow[];
  invoiceLines: InvoiceLineRow[];
};

/** Dates with a pickup in the seeded period, after the holiday shift. Nothing after today. */
export function pickupDates(weekdays: readonly number[], lastDate: string): string[] {
  const dates: string[] = [];
  for (let d = SEED_START; d <= lastDate; d = addDays(d, 1)) {
    if (!weekdays.includes(isoWeekday(d))) continue;
    const actual = shiftForHolidays(d, HOLIDAY_DATES);
    if (actual <= lastDate) dates.push(actual);
  }
  return dates;
}

function lastDayOfMonth(month: string): string {
  const firstOfNext = `${addDays(`${month}-28`, 4).slice(0, 7)}-01`;
  return addDays(firstOfNext, -1);
}

/** Expands a spec into rows. Balance is always the sum of unpaid invoices. */
export function buildAccount(spec: AccountSpec): AccountBundle {
  const accountId = seedId(`account:${spec.accountNo}`);
  const lastStop = spec.suspended ? SUSPENDED_AFTER : SEED_TODAY;
  const monthlyCents = spec.services.reduce((sum, s) => sum + s.monthlyCents, 0);

  const invoiceRows: InvoiceRow[] = [];
  const lineRows: InvoiceLineRow[] = [];
  for (const inv of spec.invoices) {
    const id = seedId(`invoice:${spec.accountNo}:${inv.month}`);
    const periodEnd = lastDayOfMonth(inv.month);
    const createdAt = at(periodEnd, "20:00");
    const lines = [
      { description: "Monthly service", amountCents: monthlyCents, kind: "base" as const },
      ...(inv.extras ?? []),
    ];
    invoiceRows.push({
      id,
      accountId,
      periodStart: `${inv.month}-01`,
      periodEnd,
      totalCents: lines.reduce((sum, l) => sum + l.amountCents, 0),
      status: inv.status,
      createdAt,
    });
    lines.forEach((line, i) =>
      lineRows.push({
        id: seedId(`line:${spec.accountNo}:${inv.month}:${i}`),
        invoiceId: id,
        ...line,
        createdAt,
      }),
    );
  }

  return {
    account: {
      id: accountId,
      accountNo: spec.accountNo,
      name: spec.name,
      type: spec.type,
      districtCode: spec.district,
      address: spec.address,
      status: spec.suspended ? "suspended" : "active",
      balanceCents: invoiceRows
        .filter((i) => i.status !== "paid")
        .reduce((sum, i) => sum + i.totalCents, 0),
      createdAt: SEED_CREATED_AT,
    },
    services: spec.services.map((s) => ({
      id: seedId(`service:${spec.accountNo}:${s.kind}`),
      accountId,
      kind: s.kind,
      weekdays: s.weekdays,
      cartSize: 96,
      monthlyCents: s.monthlyCents,
      createdAt: SEED_CREATED_AT,
    })),
    stops: spec.services.flatMap((s) =>
      pickupDates(s.weekdays, lastStop).map((date) => ({
        id: seedId(`stop:${spec.accountNo}:${s.kind}:${date}`),
        accountId,
        serviceKind: s.kind,
        routeCode: spec.route,
        serviceDate: date,
        createdAt: SEED_CREATED_AT,
        ...spec.outcome(s.kind, date),
      })),
    ),
    invoices: invoiceRows,
    invoiceLines: lineRows,
  };
}
