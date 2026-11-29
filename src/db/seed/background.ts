import { isoWeekday } from "../../domain/calendar.ts";
import { buildAccount, type AccountBundle, type AccountSpec, type StopOutcome } from "./accounts.ts";
import type { Rng } from "./random.ts";
import { at, DISTRICT_CODES, ICE_NEW_DATE, ICE_ROUTE, SEED_NOW, SEED_TODAY } from "./reference.ts";

/** About 300 ordinary accounts. Names never repeat a persona's first or last name. */
const FIRST = [
  "Alice", "Ben", "Carla", "Derek", "Elena", "Felix", "Gina", "Hugo", "Ines", "Jonas",
  "Kira", "Leon", "Mona", "Nils", "Opal", "Pavel", "Rosa", "Stefan", "Tessa", "Yusuf",
];
const LAST = [
  "Abbott", "Barros", "Castell", "Dunmore", "Eriksen", "Farrow", "Gallo", "Holloway",
  "Ibarra", "Jansen", "Kessler", "Lindqvist", "Marlowe", "Novak", "Osei",
];
const SHOP = ["Copper", "Harbor", "Juniper", "Lantern", "Meadow", "Pepper"];
const TRADE = ["Bakery", "Books", "Deli", "Florist", "Hardware"];
const STREETS = [
  "Aspen Row", "Briar Path", "Clover Street", "Drift Road", "Echo Lane",
  "Foxglove Drive", "Grove Street", "Heron Way", "Iris Court", "Jasper Street",
];

const COUNT = 300;
const COMMERCIAL = 30;

const two = (n: number) => String(n).padStart(2, "0");

/** S-04 Tuesdays in the last two weeks: the operational cause behind planted signal 1. */
const isS04Spike = (route: string, date: string) =>
  route === "S-04" && isoWeekday(date) === 2 && date >= "2026-11-24";

function drawOutcome(rng: Rng, route: string, kind: string, date: string): StopOutcome {
  const time = `${two(rng.int(7, 16))}:${two(rng.int(0, 59))}`;
  const roll = rng.int(0, 999);
  if (date === SEED_TODAY) {
    if (route === ICE_ROUTE) {
      return { status: "delayed", newDate: ICE_NEW_DATE, driverNote: "Icy roads" };
    }
    const when = at(date, time);
    return when < new Date(SEED_NOW)
      ? { status: "completed", completedAt: when }
      : { status: "pending", eta: when };
  }
  // Only about 20 stops fall in the spike, so the rate must be high enough to show.
  const missedBelow = isS04Spike(route, date) ? 160 : 30;
  if (roll < missedBelow) return { status: "missed" };
  if (roll < missedBelow + 20) {
    return { status: "not_out", driverNote: `Cart not at curb at ${time}` };
  }
  if (roll < missedBelow + 35) return { status: "blocked", driverNote: "Access blocked" };
  if (kind === "recycling" && roll < missedBelow + 55) {
    return { status: "contaminated", driverNote: "Plastic bags in recycling" };
  }
  if (roll >= 995) return { status: "unknown" };
  return { status: "completed", completedAt: at(date, time) };
}

export function buildBackground(rng: Rng): AccountBundle[] {
  return Array.from({ length: COUNT }, (_, i) => {
    const commercial = i >= COUNT - COMMERCIAL;
    const district = DISTRICT_CODES[i % 2] as "N" | "S";
    const route = `${district}-0${(Math.floor(i / 2) % 6) + 1}`;
    const day = rng.int(1, 5);
    const c = i - (COUNT - COMMERCIAL);
    const suspended = !commercial && i % 50 === 49;
    const invoiceStatus = suspended ? "overdue" : rng.chance(0.12) ? "open" : "paid";

    const spec: AccountSpec = {
      accountNo: commercial ? `GD-${2101 + c}` : `GD-${1101 + i}`,
      name: commercial
        ? `${SHOP[c % SHOP.length]} ${TRADE[Math.floor(c / SHOP.length)]}`
        : `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length)]}`,
      type: commercial ? "commercial" : "residential",
      district,
      address: `${400 + i} ${rng.pick(STREETS)}`,
      route,
      suspended,
      services: [
        {
          kind: "trash",
          weekdays: commercial ? (day <= 2 ? [day, day + 3] : [day]) : [day],
          monthlyCents: commercial ? 18000 : 3200,
        },
        ...(!commercial && rng.chance(0.4)
          ? [{ kind: "recycling" as const, weekdays: [day], monthlyCents: 0 }]
          : []),
      ],
      invoices: [
        { month: "2026-10", status: suspended ? "overdue" : "paid" },
        { month: "2026-11", status: invoiceStatus },
      ],
      outcome: (kind, date) => drawOutcome(rng, route, kind, date),
    };
    return buildAccount(spec);
  });
}
