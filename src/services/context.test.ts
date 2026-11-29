import { describe, expect, it } from "vitest";
import type { Session } from "../lib/session.ts";
import { getAccountSummary } from "./account.ts";
import { getCollectionStatus } from "./collection.ts";
import { ForbiddenError, requireCustomer, type ServiceDeps } from "./context.ts";
import { createDispatchPort } from "./dispatch.ts";
import { getSchedule } from "./schedule.ts";

const staff: Session[] = [
  { role: "staff", actorId: "demo-staff" },
  { role: "manager", actorId: "demo-manager" },
];

/** Any database or dispatch access would fail loudly with these. */
const unusable: ServiceDeps = {
  databaseUrl: "not-a-database-url",
  dispatch: createDispatchPort({
    stops: async () => {
      throw new Error("dispatch must not be read");
    },
    alerts: async () => [],
  }),
  clock: { businessNow: () => new Date(0), systemNow: () => new Date(0) },
};

describe("customer services", () => {
  it.each(staff)("requireCustomer refuses $role", (session) => {
    expect(() => requireCustomer(session)).toThrow(ForbiddenError);
  });

  it("requireCustomer accepts a customer", () => {
    expect(() =>
      requireCustomer({ role: "customer", accountId: "id", accountNo: "GD-1001" }),
    ).not.toThrow();
  });

  it.each(staff)("reads refuse $role before touching any data", async (session) => {
    await expect(getAccountSummary(session, unusable)).rejects.toThrow(ForbiddenError);
    await expect(getSchedule(session, unusable, {})).rejects.toThrow(ForbiddenError);
    await expect(getCollectionStatus(session, unusable, {})).rejects.toThrow(ForbiddenError);
  });
});
