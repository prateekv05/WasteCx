/**
 * Customer-visible writes in two steps: a tool prepares a pending action, and only the
 * customer's confirm turns it into a ticket. Duplicates are checked and written while holding
 * the account lock.
 */
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type HttpDb, type Tx } from "../db/client.ts";
import { auditLog, pendingActions, ticketEvents, tickets } from "../db/schema.ts";
import { containerRoute, type ContainerIssue } from "../domain/containers.ts";
import type { ServiceKind } from "../domain/schedule.ts";
import type { CustomerSession, Session } from "../lib/session.ts";
import { loadAccountContext } from "./account.ts";
import { getCollectionStatus } from "./collection.ts";
import {
  isId,
  NOT_FOUND,
  ownsConversation,
  requireCustomer,
  withAccountLock,
  type Refusal,
  type ServiceDeps,
  type ServiceResult,
} from "./context.ts";

const PENDING_TTL_MS = 10 * 60 * 1000;

export const ACCESS_NOTICE = "By confirming, you confirm access to your cart is clear.";

export type PrepareInput = {
  type: "missed_pickup" | "return_trip" | "container";
  date?: string;
  serviceKind?: ServiceKind;
  containerIssue?: ContainerIssue;
  note?: string;
};

const payloadSchema = z.object({
  date: z.string().nullable(),
  serviceKinds: z.array(z.enum(["trash", "recycling"])),
  feeCents: z.number().int().nullable(),
  containerIssue: z.enum(["damaged", "missing"]).nullable(),
  note: z.string().nullable(),
  accessNotice: z.string().nullable(),
});

/** What the customer is shown and what confirm acts on. */
export type PendingPayload = z.infer<typeof payloadSchema>;

type Eligible = { status: "eligible"; terms: Omit<PendingPayload, "note"> };
type Eligibility = Eligible | Refusal | { status: "unavailable" };

const refused = (reason: Refusal["reason"], extra: Partial<Refusal> = {}): Refusal => ({
  status: "refused",
  reason,
  ...extra,
});

/** What the rules allow right now. Used to prepare, and again to confirm. */
async function checkEligibility(
  session: CustomerSession,
  deps: ServiceDeps,
  input: Omit<PrepareInput, "note">,
): Promise<Eligibility> {
  const { account, services } = await loadAccountContext(session, deps);
  if (account.status === "suspended") return refused("account_suspended");
  const { type, serviceKind, containerIssue } = input;

  if (type === "container") {
    if (!containerIssue) return refused("missing_container_issue");
    if (containerRoute(containerIssue) === "service_change") return refused("service_change");
    if (serviceKind && !services.some((s) => s.kind === serviceKind)) return refused("not_eligible");
    return {
      status: "eligible",
      terms: {
        date: null,
        serviceKinds: serviceKind ? [serviceKind] : [],
        feeCents: null,
        // Only the issues that make a ticket get this far.
        containerIssue: containerIssue as "damaged" | "missing",
        accessNotice: null,
      },
    };
  }

  const read = await getCollectionStatus(session, deps, { date: input.date });
  if (read.status !== "ok") return read;
  const asked = read.data.stops.filter((s) => !serviceKind || s.service === serviceKind);
  const allowed = asked.filter((s) => s.decision.ticketKind === type);
  // A stop moved onto this date keeps its own service day, so prefer an exact match.
  const first = allowed.find((s) => s.serviceDate === input.date) ?? allowed[0];
  if (!first) return refused("not_eligible", { decisionCode: asked[0]?.decision.code });

  // One ticket per service day, covering every service on it that qualifies.
  const covered = allowed.filter((s) => s.serviceDate === first.serviceDate);
  return {
    status: "eligible",
    terms: {
      date: first.serviceDate,
      serviceKinds: covered.map((s) => s.service),
      feeCents: first.decision.feeCents,
      containerIssue: null,
      accessNotice: covered.some((s) => s.decision.code === "confirm_access") ? ACCESS_NOTICE : null,
    },
  };
}

/** The unresolved ticket that already covers this request, if any. */
async function findOpenTicket(
  tx: Tx,
  accountId: string,
  type: PrepareInput["type"],
  date: string | null,
) {
  const [ticket] = await tx
    .select({ id: tickets.id, ref: tickets.ref })
    .from(tickets)
    .where(
      and(
        eq(tickets.accountId, accountId),
        eq(tickets.type, type),
        date === null ? undefined : eq(tickets.serviceDate, date),
        ne(tickets.status, "resolved"),
      ),
    )
    .limit(1);
  return ticket;
}

export async function prepareServiceTicket(
  session: Session,
  deps: ServiceDeps,
  conversationId: string,
  input: PrepareInput,
): Promise<
  ServiceResult<{
    pendingActionId: string;
    kind: PrepareInput["type"];
    payload: PendingPayload;
    expiresAt: string;
  }>
> {
  requireCustomer(session);
  const { accountId } = session;
  if (!(await ownsConversation(deps, accountId, conversationId))) return NOT_FOUND;

  const eligibility = await checkEligibility(session, deps, input);
  if (eligibility.status !== "eligible") return eligibility;
  const payload: PendingPayload = { ...eligibility.terms, note: input.note ?? null };
  const kind = input.type;

  return withAccountLock(deps, accountId, async (tx) => {
    const now = deps.clock.systemNow();
    const [pending] = await tx
      .select({ id: pendingActions.id })
      .from(pendingActions)
      .where(
        and(
          eq(pendingActions.accountId, accountId),
          eq(pendingActions.kind, kind),
          isNull(pendingActions.executedAt),
          gt(pendingActions.expiresAt, now),
          payload.date === null
            ? undefined
            : sql`${pendingActions.payload}->>'date' = ${payload.date}`,
        ),
      )
      .limit(1);
    if (pending) return refused("already_pending", { pendingActionId: pending.id });

    const open = await findOpenTicket(tx, accountId, kind, payload.date);
    if (open) return refused("already_open", { ticketRef: open.ref });

    const expiresAt = new Date(now.getTime() + PENDING_TTL_MS);
    const [created] = await tx
      .insert(pendingActions)
      .values({ conversationId, accountId, kind, payload, expiresAt })
      .returning({ id: pendingActions.id });
    return {
      status: "ok" as const,
      data: { pendingActionId: created!.id, kind, payload, expiresAt: expiresAt.toISOString() },
    };
  });
}

/**
 * What the customer confirmed, kept on the ticket itself: the pending action is deleted
 * along with its conversation.
 */
function ticketSummary(kind: PrepareInput["type"], shown: PendingPayload): string {
  const services = shown.serviceKinds.join(", ");
  const what =
    kind === "container"
      ? `Container: ${shown.containerIssue}${services ? ` (${services})` : ""}.`
      : `Services: ${services}.`;
  return [
    what,
    shown.accessNotice && "Customer confirmed access is clear.",
    shown.note && `Note: ${shown.note}`,
  ]
    .filter(Boolean)
    .join(" ");
}

type ConfirmResult = ServiceResult<{ ticketRef: string; alreadyExecuted: boolean }>;

/** Scoped to the account, so another account's ID looks the same as a missing one. */
async function findAction(db: Tx | HttpDb, accountId: string, id: string) {
  const [action] = await db
    .select()
    .from(pendingActions)
    .where(and(eq(pendingActions.id, id), eq(pendingActions.accountId, accountId)));
  return action;
}

type Action = NonNullable<Awaited<ReturnType<typeof findAction>>>;

/** The answers that do not depend on eligibility: gone, already done, expired, not supported. */
async function settled(
  db: Tx | HttpDb,
  action: Action | undefined,
  now: Date,
): Promise<ConfirmResult | null> {
  if (!action) return NOT_FOUND;
  if (action.executedAt) {
    if (!action.resultTicketId) return NOT_FOUND;
    const [ticket] = await db
      .select({ ref: tickets.ref })
      .from(tickets)
      .where(and(eq(tickets.id, action.resultTicketId), eq(tickets.accountId, action.accountId)));
    return ticket
      ? { status: "ok", data: { ticketRef: ticket.ref, alreadyExecuted: true } }
      : NOT_FOUND;
  }
  if (now >= action.expiresAt) return refused("expired");
  if (action.kind === "bulk_pickup") return refused("unsupported");
  return null;
}

/** Executes a pending action the signed-in customer clicked to confirm. Safe to repeat. */
export async function confirmAction(
  session: Session,
  deps: ServiceDeps,
  actionId: string,
): Promise<ConfirmResult> {
  requireCustomer(session);
  const { accountId, accountNo } = session;
  if (!isId(actionId)) return NOT_FOUND;

  const db = getDb(deps.databaseUrl);
  const found = await findAction(db, accountId, actionId);
  const early = await settled(db, found, deps.clock.systemNow());
  if (early) return early;

  // Dispatch is read before the transaction, so a slow read never holds the account lock.
  const kind = found!.kind as PrepareInput["type"];
  const shown = payloadSchema.parse(found!.payload);
  const eligibility = await checkEligibility(session, deps, {
    type: kind,
    date: shown.date ?? undefined,
    containerIssue: shown.containerIssue ?? undefined,
    // A container request names at most one cart; dated requests are rechecked as a whole day.
    serviceKind: kind === "container" ? shown.serviceKinds[0] : undefined,
  });

  return withAccountLock(deps, accountId, async (tx): Promise<ConfirmResult> => {
    // Read again: a parallel confirm may have finished while we waited for the lock.
    const action = await findAction(tx, accountId, actionId);
    const now = deps.clock.systemNow();
    const done = await settled(tx, action, now);
    if (done) return done;

    if (eligibility.status !== "eligible") return eligibility;
    const { terms } = eligibility;
    const same =
      terms.date === shown.date &&
      terms.feeCents === shown.feeCents &&
      shown.serviceKinds.every((s) => terms.serviceKinds.includes(s)) &&
      // A cart reported blocked since then needs the access confirmation the customer never saw.
      (terms.accessNotice === null || shown.accessNotice !== null);
    if (!same) {
      // Expire it, so the customer can ask again at once and see the current terms.
      await tx.update(pendingActions).set({ expiresAt: now }).where(eq(pendingActions.id, actionId));
      return refused("changed");
    }

    const markExecuted = (resultTicketId: string) =>
      tx
        .update(pendingActions)
        .set({ executedAt: now, resultTicketId })
        .where(eq(pendingActions.id, actionId));

    const open = await findOpenTicket(tx, accountId, kind, shown.date);
    if (open) {
      await markExecuted(open.id);
      return { status: "ok", data: { ticketRef: open.ref, alreadyExecuted: true } };
    }

    const [ticket] = await tx
      .insert(tickets)
      .values({
        accountId,
        conversationId: action!.conversationId,
        type: kind,
        serviceDate: shown.date,
        feeCents: shown.feeCents,
        aiSummary: ticketSummary(kind, shown),
      })
      .returning({ id: tickets.id, ref: tickets.ref });
    await tx
      .insert(ticketEvents)
      .values({ ticketId: ticket!.id, actorRole: "customer", kind: "created" });
    await tx.insert(auditLog).values({
      actorRole: "customer",
      actorId: accountNo,
      action: "ticket_created",
      target: ticket!.ref,
      detail: { ticketId: ticket!.id, type: kind, pendingActionId: actionId },
    });
    await markExecuted(ticket!.id);
    return { status: "ok", data: { ticketRef: ticket!.ref, alreadyExecuted: false } };
  });
}
