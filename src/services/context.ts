/** What every service receives and returns. Account scope always comes from the session. */
import { sql } from "drizzle-orm";
import { withTransaction, type Tx } from "../db/client.ts";
import type { DecisionCode } from "../domain/collection-status.ts";
import type { Clock } from "../lib/clock.ts";
import type { CustomerSession, Session } from "../lib/session.ts";
import type { DispatchPort } from "./dispatch.ts";

export type ServiceDeps = {
  databaseUrl: string;
  dispatch: DispatchPort;
  clock: Pick<Clock, "businessNow" | "systemNow">;
};

export type RefusalReason =
  | "invalid_input"
  | "not_found"
  | "already_pending"
  | "already_open"
  | "not_eligible"
  | "service_change"
  | "missing_container_issue"
  | "account_suspended"
  | "expired"
  | "changed"
  | "unsupported";

export type Refusal = {
  status: "refused";
  reason: RefusalReason;
  pendingActionId?: string;
  ticketRef?: string;
  decisionCode?: DecisionCode;
};

export type ServiceResult<T> = { status: "ok"; data: T } | Refusal | { status: "unavailable" };

export class ForbiddenError extends Error {
  constructor() {
    super("This action is for signed-in customers only.");
    this.name = "ForbiddenError";
  }
}

export function requireCustomer(session: Session): asserts session is CustomerSession {
  if (session.role !== "customer") throw new ForbiddenError();
}

/**
 * Runs `fn` in a transaction holding a lock on the account, so two requests for the same
 * account check for duplicates and write one at a time. Released at commit or rollback.
 */
export function withAccountLock<T>(
  deps: ServiceDeps,
  accountId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return withTransaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${accountId}, 0))`);
    return fn(tx);
  }, deps.databaseUrl);
}
