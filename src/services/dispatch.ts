/**
 * Read access to the (simulated) dispatch system. Every read has a timeout and retries, and
 * ends as data or "unavailable", so callers never have to catch. The port has no writes.
 */
import { and, asc, between, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { collectionStops, serviceAlerts } from "../db/schema.ts";
import type { StopFact } from "../domain/schedule.ts";
import { parseDispatchEnv } from "../lib/env.ts";

export type StopRecord = StopFact & { routeCode: string };

export type DispatchAlert = {
  routeCode: string | null;
  startsOn: string;
  endsOn: string;
  message: string;
};

export type AlertQuery = {
  districtCode: string;
  routeCodes: readonly string[];
  from: string;
  to: string;
};

export type DispatchResult<T> = { status: "ok"; data: T } | { status: "unavailable" };

export interface DispatchSource {
  stops(accountId: string, from: string, to: string): Promise<StopRecord[]>;
  alerts(query: AlertQuery): Promise<DispatchAlert[]>;
}

export interface DispatchPort {
  readStops(
    accountId: string,
    range: { from: string; to: string },
  ): Promise<DispatchResult<StopRecord[]>>;
  readAlerts(query: AlertQuery): Promise<DispatchResult<DispatchAlert[]>>;
}

const TIMEOUT_MS = 5000;
/** One retry per entry, waiting that long first. */
const BACKOFF_MS = [200, 400] as const;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function withTimeout<T>(read: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException("Dispatch read timed out", "TimeoutError")), ms);
  });
  try {
    return await Promise.race([read(), expired]);
  } finally {
    clearTimeout(timer);
  }
}

/** The message of the first alert covering a stop's route and dates. */
export function alertFor(alerts: readonly DispatchAlert[], stop: StopRecord): string | null {
  const until = stop.newDate ?? stop.serviceDate;
  const alert = alerts.find(
    (a) =>
      (a.routeCode === null || a.routeCode === stop.routeCode) &&
      a.startsOn <= until &&
      a.endsOn >= stop.serviceDate,
  );
  return alert?.message ?? null;
}

export function createDispatchPort(
  source: DispatchSource,
  options: { fail?: boolean; timeoutMs?: number; backoffMs?: readonly number[] } = {},
): DispatchPort {
  const { fail = false, timeoutMs = TIMEOUT_MS, backoffMs = BACKOFF_MS } = options;

  async function attempt<T>(read: () => Promise<T>): Promise<DispatchResult<T>> {
    if (fail) return { status: "unavailable" };
    for (let retry = 0; ; retry++) {
      try {
        return { status: "ok", data: await withTimeout(read, timeoutMs) };
      } catch (error) {
        const delay = backoffMs[retry];
        if (delay === undefined) {
          // The name only: driver messages can carry connection details.
          console.error("dispatch unavailable:", error instanceof Error ? error.name : "unknown");
          return { status: "unavailable" };
        }
        await sleep(delay);
      }
    }
  }

  return {
    readStops: (accountId, { from, to }) => attempt(() => source.stops(accountId, from, to)),
    readAlerts: (query) => attempt(() => source.alerts(query)),
  };
}

/** The simulated dispatch system lives in the same database as everything else. */
export function databaseDispatchSource(databaseUrl: string): DispatchSource {
  return {
    stops: (accountId, from, to) =>
      getDb(databaseUrl)
        .select({
          serviceKind: collectionStops.serviceKind,
          routeCode: collectionStops.routeCode,
          serviceDate: collectionStops.serviceDate,
          status: collectionStops.status,
          newDate: collectionStops.newDate,
          completedAt: collectionStops.completedAt,
          eta: collectionStops.eta,
          driverNote: collectionStops.driverNote,
        })
        .from(collectionStops)
        .where(
          and(
            eq(collectionStops.accountId, accountId),
            between(collectionStops.serviceDate, from, to),
          ),
        )
        .orderBy(asc(collectionStops.serviceDate), asc(collectionStops.serviceKind)),

    alerts: ({ districtCode, routeCodes, from, to }) =>
      getDb(databaseUrl)
        .select({
          routeCode: serviceAlerts.routeCode,
          startsOn: serviceAlerts.startsOn,
          endsOn: serviceAlerts.endsOn,
          message: serviceAlerts.message,
        })
        .from(serviceAlerts)
        .where(
          and(
            eq(serviceAlerts.districtCode, districtCode),
            // A null route is a district-wide alert.
            or(isNull(serviceAlerts.routeCode), inArray(serviceAlerts.routeCode, [...routeCodes])),
            lte(serviceAlerts.startsOn, to),
            gte(serviceAlerts.endsOn, from),
          ),
        )
        .orderBy(asc(serviceAlerts.startsOn)),
  };
}

export function dispatchPortFromEnv(
  databaseUrl: string,
  env: Record<string, string | undefined>,
): DispatchPort {
  return createDispatchPort(databaseDispatchSource(databaseUrl), {
    fail: parseDispatchEnv(env).DISPATCH_FAIL,
  });
}
