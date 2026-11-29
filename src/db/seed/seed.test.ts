import { describe, expect, it } from "vitest";
import { isoWeekday, shiftForHolidays } from "@/domain/calendar";
import { buildDataset } from "./dataset";
import { HOLIDAY_DATES, ROUTES, SEED_NOW, SEED_TODAY, SERVICE_ALERTS, DISTRICTS } from "./reference";
import { resetDemo } from "./reset";
import { assertDemoNow } from "./write";

const data = buildDataset();
const all = [...data.personas, ...data.background];
const now = new Date(SEED_NOW).getTime();

function persona(no: string) {
  const bundle = data.personas.find((p) => p.account.accountNo === no);
  if (!bundle) throw new Error(`No persona ${no}`);
  return bundle;
}

/** Literal expectations copied from docs/SEED_DATA.md, independent of the generator. */
const MON = 1, TUE = 2, WED = 3, THU = 4, FRI = 5;
describe("persona table", () => {
  it.each([
    ["GD-1001", "Maria Lopez", "N", [WED]],
    ["GD-1002", "James Carter", "N", [TUE]],
    ["GD-1003", "Priya Nair", "N", [TUE]],
    ["GD-1004", "Wei Chen", "S", [TUE]],
    ["GD-1005", "Aisha Bello", "N", [TUE]],
    ["GD-1006", "Robert Hale", "S", [TUE]],
    ["GD-1007", "Dana Brooks", "S", [TUE]],
    ["GD-1008", "Luis Ortega", "N", [WED]],
    ["GD-1009", "Sam Whitfield", "S", [TUE]],
    ["GD-1010", "Nora Quinn", "N", [THU]],
    ["GD-1011", "Omar Haddad", "S", [FRI]],
    ["GD-1012", "Grace Kim", "N", [MON]],
    ["GD-1013", "Victor Ruiz", "S", [MON]],
    ["GD-2001", "Bluebird Cafe", "N", [MON, THU]],
  ])("%s %s is in %s on %j", (no, name, district, weekdays) => {
    const { account, services } = persona(no);
    expect(account).toMatchObject({ name, districtCode: district });
    expect(account.type).toBe(no === "GD-2001" ? "commercial" : "residential");
    expect(account.status).toBe(no === "GD-1007" ? "suspended" : "active");
    expect(services.every((s) => JSON.stringify(s.weekdays) === JSON.stringify(weekdays))).toBe(true);
    const kinds = services.map((s) => s.kind);
    expect(kinds).toEqual(["GD-1001", "GD-1006"].includes(no) ? ["trash", "recycling"] : ["trash"]);
    expect(services.reduce((n, s) => n + s.monthlyCents, 0)).toBe(no === "GD-2001" ? 18000 : 3200);
  });

  it("has exactly 14 personas", () => expect(data.personas).toHaveLength(14));

  // Instants in UTC: 15:30 CST = 21:30Z, 09:14 CST = 15:14Z.
  it.each([
    ["GD-1001", "trash", "2026-12-02", { status: "pending", eta: new Date("2026-12-02T21:30:00Z") }],
    ["GD-1001", "recycling", "2026-12-02", { status: "pending", eta: new Date("2026-12-02T21:30:00Z") }],
    ["GD-1002", "trash", "2026-12-01", { status: "not_out", driverNote: "Cart not at curb at 07:12" }],
    ["GD-1003", "trash", "2026-12-01", { status: "completed", completedAt: new Date("2026-12-01T15:14:00Z") }],
    ["GD-1004", "trash", "2026-12-01", { status: "missed" }],
    ["GD-1005", "trash", "2026-12-01", { status: "blocked", driverNote: "Parked car blocking cart" }],
    ["GD-1006", "trash", "2026-12-01", { status: "completed" }],
    ["GD-1006", "recycling", "2026-12-01", { status: "contaminated", driverNote: "Food waste in recycling" }],
    ["GD-1008", "trash", "2026-12-02", { status: "delayed", newDate: "2026-12-03" }],
    ["GD-1009", "trash", "2026-12-01", { status: "unknown" }],
    ["GD-1012", "trash", "2026-11-30", { status: "missed" }],
    ["GD-1013", "trash", "2026-11-30", { status: "missed" }],
    ["GD-2001", "trash", "2026-11-30", { status: "completed" }],
  ])("%s %s stop on %s", (no, kind, date, expected) => {
    const stop = persona(no).stops.find((s) => s.serviceKind === kind && s.serviceDate === date);
    expect(stop).toMatchObject(expected);
    // Each persona's special state is also the latest stop on record.
    const last = persona(no).stops.map((s) => s.serviceDate).sort().at(-1);
    expect(last).toBe(date);
  });

  it("only the states in the table differ from completed", () => {
    const unusual = data.personas.flatMap((p) => p.stops.filter((s) => s.status !== "completed"));
    expect(unusual).toHaveLength(10);
  });

  it("GD-1007 owes $142.00 and has no pickups while on hold", () => {
    const p = persona("GD-1007");
    expect(p.account.balanceCents).toBe(14200);
    expect(p.stops.every((s) => s.serviceDate <= "2026-11-17")).toBe(true);
  });

  it("GD-1008's ice alert covers Luis but not Maria", () => {
    const [alert] = SERVICE_ALERTS;
    expect(SERVICE_ALERTS).toHaveLength(1);
    expect(alert).toMatchObject({ districtCode: "N", startsOn: "2026-12-02", endsOn: "2026-12-03" });
    expect(persona("GD-1008").stops[0]?.routeCode).toBe(alert?.routeCode);
    expect(persona("GD-1001").stops[0]?.routeCode).not.toBe(alert?.routeCode);
  });

  it("GD-1010's November invoice is exactly one $18 extra pickup higher", () => {
    const p = persona("GD-1010");
    expect(p.invoices.map((i) => [i.periodStart, i.periodEnd, i.totalCents])).toEqual([
      ["2026-10-01", "2026-10-31", 3200],
      ["2026-11-01", "2026-11-30", 5000],
    ]);
    const november = p.invoiceLines.filter((l) => l.invoiceId === p.invoices[1]?.id);
    expect(november.map((l) => [l.kind, l.amountCents])).toEqual([
      ["base", 3200],
      ["extra_pickup", 1800],
    ]);
  });

  it("GD-1011 is next due Dec 4, and Christmas week moves to Sat Dec 26", () => {
    expect(shiftForHolidays("2026-12-04", HOLIDAY_DATES)).toBe("2026-12-04");
    expect(shiftForHolidays("2026-12-25", HOLIDAY_DATES)).toBe("2026-12-26");
    const thanksgivingWeek = persona("GD-1011").stops.filter((s) => s.serviceDate >= "2026-11-23");
    expect(thanksgivingWeek.map((s) => s.serviceDate)).toEqual(["2026-11-28"]);
  });

  it.each([
    ["GD-1012", "inside", true],
    ["GD-1013", "outside", false],
  ])("%s's Nov 30 miss is %s the report window", (no, _label, inside) => {
    const district = DISTRICTS.find((d) => d.code === persona(no).account.districtCode);
    const close = new Date("2026-11-30T18:00:00-06:00").getTime() + (district?.reportWindowHours ?? 0) * 3_600_000;
    expect(now <= close).toBe(inside);
  });
});

describe("dataset invariants", () => {
  it("has the documented volumes", () => {
    expect(data.background).toHaveLength(300);
    expect(ROUTES).toHaveLength(12);
    expect(data.history.conversations).toHaveLength(600);
    const dates = all.flatMap((b) => b.stops.map((s) => s.serviceDate)).sort();
    expect(dates[0]).toBe("2026-10-07");
    expect(dates.at(-1)).toBe(SEED_TODAY);
  });

  it("has unique account numbers, names and addresses (the eval leak check needs this)", () => {
    for (const key of ["accountNo", "name", "address"] as const) {
      expect(new Set(all.map((b) => b.account[key])).size).toBe(all.length);
    }
  });

  it("keeps every balance equal to unpaid invoices, and totals equal to lines", () => {
    for (const b of all) {
      const unpaid = b.invoices.filter((i) => i.status !== "paid");
      expect(b.account.balanceCents).toBe(unpaid.reduce((n, i) => n + i.totalCents, 0));
      for (const i of b.invoices) {
        const lines = b.invoiceLines.filter((l) => l.invoiceId === i.id);
        expect(lines.reduce((n, l) => n + l.amountCents, 0)).toBe(i.totalCents);
      }
    }
  });

  it("schedules nothing on a holiday or Sunday, one stop per account, kind and day", () => {
    const stops = all.flatMap((b) => b.stops);
    const keys = stops.map((s) => `${s.accountId}:${s.serviceKind}:${s.serviceDate}`);
    expect(new Set(keys).size).toBe(stops.length);
    expect(stops.some((s) => HOLIDAY_DATES.includes(s.serviceDate))).toBe(false);
    expect(stops.some((s) => isoWeekday(s.serviceDate) === 7)).toBe(false);
  });

  it("records nothing after the demo moment, and leaves no past stop pending", () => {
    const { conversations, messages, tickets, ticketEvents, feedback } = data.history;
    for (const row of [...conversations, ...messages, ...tickets, ...ticketEvents, ...feedback]) {
      expect(row.createdAt?.getTime()).toBeLessThanOrEqual(now);
    }
    for (const s of all.flatMap((b) => b.stops)) {
      if (s.completedAt) expect(s.completedAt.getTime()).toBeLessThanOrEqual(now);
      if (s.status === "pending") expect(s.serviceDate).toBe(SEED_TODAY);
    }
  });

  it("roughly triples (2x to 4x) the S-04 Tuesday miss rate in the last two weeks", () => {
    const rate = (recent: boolean) => {
      const stops = data.background.flatMap((b) => b.stops).filter(
        (s) => s.routeCode === "S-04" && isoWeekday(s.serviceDate) === 2 && (s.serviceDate >= "2026-11-24") === recent,
      );
      return stops.filter((s) => s.status === "missed").length / stops.length;
    };
    expect(rate(true) / rate(false)).toBeGreaterThanOrEqual(2);
    expect(rate(true) / rate(false)).toBeLessThanOrEqual(4);
  });

  it("marks all history synthetic and keeps it off personas", () => {
    const ids = new Set(data.personas.map((p) => p.account.id));
    expect(data.history.conversations.every((c) => c.synthetic && !ids.has(c.accountId))).toBe(true);
    expect(data.history.tickets.every((t) => !ids.has(t.accountId))).toBe(true);
  });

  it("ties every service-day ticket to a stop with that problem", () => {
    const stops = data.background.flatMap((b) => b.stops);
    for (const t of data.history.tickets.filter((t) => t.serviceDate)) {
      const statuses = stops
        .filter((s) => s.accountId === t.accountId && s.serviceDate === t.serviceDate)
        .map((s) => s.status);
      const allowed = t.type === "return_trip" ? ["not_out"] : ["missed", "blocked"];
      expect(statuses.some((s) => allowed.includes(s ?? ""))).toBe(true);
    }
  });

  it("is deterministic", () => expect(buildDataset()).toEqual(data));
});

describe("guards", () => {
  it("rejects a DEMO_NOW that differs from the seed moment", () => {
    expect(() => assertDemoNow(undefined)).toThrow("DEMO_NOW");
    expect(() => assertDemoNow("2026-12-03T14:00:00-06:00")).toThrow("DEMO_NOW");
    expect(() => assertDemoNow("2026-12-02T20:00:00Z")).not.toThrow();
  });

  // An unreachable URL: the guard must fire before any connection.
  const url = "postgresql://u:p@localhost:1/none";
  it.each([undefined, "", "0", "true", "yes"])("refuses reset when ALLOW_DB_RESET=%s", async (v) => {
    await expect(resetDemo(url, { ALLOW_DB_RESET: v, DEMO_NOW: SEED_NOW })).rejects.toThrow("Refusing to reset");
  });
  it("refuses reset when DEMO_NOW does not match", async () => {
    await expect(resetDemo(url, { ALLOW_DB_RESET: "1" })).rejects.toThrow("DEMO_NOW");
  });
});
