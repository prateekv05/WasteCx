import { asc, eq } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { accounts, districts, holidays, services } from "../db/schema.ts";
import type { ServiceKind } from "../domain/schedule.ts";
import type { Session } from "../lib/session.ts";
import { requireCustomer, type ServiceDeps, type ServiceResult } from "./context.ts";

/** The signed-in customer's own account with everything the rules need about it. */
export async function loadAccountContext(session: Session, deps: ServiceDeps) {
  requireCustomer(session);
  const db = getDb(deps.databaseUrl);

  const [found] = await db
    .select({ account: accounts, district: districts })
    .from(accounts)
    .innerJoin(districts, eq(districts.code, accounts.districtCode))
    .where(eq(accounts.id, session.accountId));
  if (!found) throw new Error("The session's account does not exist.");

  const [subscribed, closed] = await Promise.all([
    db
      .select({ kind: services.kind, weekdays: services.weekdays, monthlyCents: services.monthlyCents })
      .from(services)
      .where(eq(services.accountId, session.accountId))
      .orderBy(asc(services.kind)),
    db
      .select({ date: holidays.date, name: holidays.name })
      .from(holidays)
      .where(eq(holidays.districtCode, found.district.code)),
  ]);
  return { ...found, services: subscribed, holidays: closed };
}

export type AccountSummary = {
  accountNo: string;
  name: string;
  status: "active" | "suspended";
  balanceCents: number;
  services: { kind: ServiceKind; monthlyCents: number }[];
};

export async function getAccountSummary(
  session: Session,
  deps: ServiceDeps,
): Promise<ServiceResult<AccountSummary>> {
  const { account, services: subscribed } = await loadAccountContext(session, deps);
  return {
    status: "ok",
    data: {
      accountNo: account.accountNo,
      name: account.name,
      status: account.status,
      balanceCents: account.balanceCents,
      services: subscribed.map(({ kind, monthlyCents }) => ({ kind, monthlyCents })),
    },
  };
}
