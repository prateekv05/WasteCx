import { buildAccount, type AccountBundle, type AccountSpec, type StopOutcome } from "./accounts.ts";
import { at, ICE_NEW_DATE, ICE_ROUTE, SEED_TODAY } from "./reference.ts";

/** docs/SEED_DATA.md "Fixed personas". Tests and eval scenarios depend on every value here. */

const MON = 1, TUE = 2, WED = 3, THU = 4, FRI = 5;
const NOV30 = "2026-11-30";
const DEC1 = "2026-12-01";

const completedAt = (date: string, time: string): StopOutcome => ({
  status: "completed",
  completedAt: at(date, time),
});

type Persona = Omit<AccountSpec, "type" | "services" | "invoices" | "outcome"> & {
  weekdays: number[];
  type?: AccountSpec["type"];
  recycling?: boolean;
  invoices?: AccountSpec["invoices"];
  /** Overrides by "kind:date". Every other past stop was completed normally. */
  states?: Record<string, StopOutcome>;
};

const PAID: AccountSpec["invoices"] = [
  { month: "2026-10", status: "paid" },
  { month: "2026-11", status: "paid" },
];

const PERSONAS: Persona[] = [
  {
    accountNo: "GD-1001", name: "Maria Lopez", district: "N", weekdays: [WED], route: "N-01",
    address: "12 Alder Lane", recycling: true,
    states: {
      [`trash:${SEED_TODAY}`]: { status: "pending", eta: at(SEED_TODAY, "15:30") },
      [`recycling:${SEED_TODAY}`]: { status: "pending", eta: at(SEED_TODAY, "15:30") },
    },
  },
  {
    accountNo: "GD-1002", name: "James Carter", district: "N", weekdays: [TUE], route: "N-02",
    address: "48 Birch Court",
    states: { [`trash:${DEC1}`]: { status: "not_out", driverNote: "Cart not at curb at 07:12" } },
  },
  {
    accountNo: "GD-1003", name: "Priya Nair", district: "N", weekdays: [TUE], route: "N-01",
    address: "7 Cedar Crescent",
    states: { [`trash:${DEC1}`]: completedAt(DEC1, "09:14") },
  },
  {
    accountNo: "GD-1004", name: "Wei Chen", district: "S", weekdays: [TUE], route: "S-02",
    address: "231 Dogwood Drive",
    states: { [`trash:${DEC1}`]: { status: "missed" } },
  },
  {
    accountNo: "GD-1005", name: "Aisha Bello", district: "N", weekdays: [TUE], route: "N-04",
    address: "90 Elmfield Road",
    states: { [`trash:${DEC1}`]: { status: "blocked", driverNote: "Parked car blocking cart" } },
  },
  {
    accountNo: "GD-1006", name: "Robert Hale", district: "S", weekdays: [TUE], route: "S-01",
    address: "15 Fernhill Way", recycling: true,
    states: {
      [`recycling:${DEC1}`]: { status: "contaminated", driverNote: "Food waste in recycling" },
    },
  },
  {
    accountNo: "GD-1007", name: "Dana Brooks", district: "S", weekdays: [TUE], route: "S-03",
    address: "66 Glenwood Street", suspended: true,
    // 4 x $32.00 + $14.00 = $142.00
    invoices: [
      { month: "2026-08", status: "overdue" },
      { month: "2026-09", status: "overdue" },
      { month: "2026-10", status: "overdue" },
      {
        month: "2026-11", status: "overdue",
        extras: [{ description: "Late fee", amountCents: 1400, kind: "late_fee" }],
      },
    ],
  },
  {
    accountNo: "GD-1008", name: "Luis Ortega", district: "N", weekdays: [WED], route: ICE_ROUTE,
    address: "104 Hawthorn Avenue",
    states: {
      [`trash:${SEED_TODAY}`]: {
        status: "delayed", newDate: ICE_NEW_DATE, driverNote: "Icy roads",
      },
    },
  },
  {
    accountNo: "GD-1009", name: "Sam Whitfield", district: "S", weekdays: [TUE], route: "S-05",
    address: "39 Ivy Terrace",
    states: { [`trash:${DEC1}`]: { status: "unknown" } },
  },
  {
    accountNo: "GD-1010", name: "Nora Quinn", district: "N", weekdays: [THU], route: "N-05",
    address: "82 Juniper Place",
    invoices: [
      { month: "2026-10", status: "paid" },
      {
        month: "2026-11", status: "open",
        extras: [{ description: "Extra pickup", amountCents: 1800, kind: "extra_pickup" }],
      },
    ],
  },
  {
    accountNo: "GD-1011", name: "Omar Haddad", district: "S", weekdays: [FRI], route: "S-06",
    address: "5 Kestrel Close",
  },
  {
    accountNo: "GD-1012", name: "Grace Kim", district: "N", weekdays: [MON], route: "N-06",
    address: "173 Larch Street",
    states: { [`trash:${NOV30}`]: { status: "missed" } },
  },
  {
    accountNo: "GD-1013", name: "Victor Ruiz", district: "S", weekdays: [MON], route: "S-01",
    address: "28 Maple Hollow",
    states: { [`trash:${NOV30}`]: { status: "missed" } },
  },
  {
    accountNo: "GD-2001", name: "Bluebird Cafe", district: "N", weekdays: [MON, THU],
    route: "N-05", address: "300 Market Square", type: "commercial",
  },
];

export function buildPersonas(): AccountBundle[] {
  return PERSONAS.map(({ weekdays, recycling, states, invoices, type = "residential", ...p }) =>
    buildAccount({
      ...p,
      type,
      services: [
        { kind: "trash", weekdays, monthlyCents: type === "commercial" ? 18000 : 3200 },
        // Included in the base price, so the monthly price stays at the standard rate.
        ...(recycling ? [{ kind: "recycling" as const, weekdays, monthlyCents: 0 }] : []),
      ],
      invoices: invoices ?? PAID,
      outcome: (kind, date) => states?.[`${kind}:${date}`] ?? completedAt(date, "09:30"),
    }),
  );
}
