/** Hand-off to a person. No click needed: it changes nothing about the customer's service. */
import { and, eq, ne } from "drizzle-orm";
import { auditLog, conversations, ticketEvents, tickets } from "../db/schema.ts";
import {
  escalationPriority,
  escalationTicketType,
  SAFETY_INSTRUCTION,
  type Priority,
  type ReasonCode,
} from "../domain/escalation.ts";
import type { Session } from "../lib/session.ts";
import {
  NOT_FOUND,
  ownsConversation,
  requireCustomer,
  withAccountLock,
  type ServiceDeps,
  type ServiceResult,
} from "./context.ts";

export type EscalationInput = {
  reasonCode: ReasonCode;
  summary: string;
  recommendedAction: string;
};

export type EscalationResult = {
  ticketRef: string;
  reasonCode: ReasonCode;
  priority: Priority;
  alreadyOpen: boolean;
  safetyInstruction: string | null;
};

export async function escalate(
  session: Session,
  deps: ServiceDeps,
  conversationId: string,
  input: EscalationInput,
): Promise<ServiceResult<EscalationResult>> {
  requireCustomer(session);
  const { accountId, accountNo } = session;
  if (!(await ownsConversation(deps, accountId, conversationId))) return NOT_FOUND;
  const { reasonCode, summary, recommendedAction } = input;

  const done = (
    ticketRef: string,
    priority: Priority,
    alreadyOpen: boolean,
  ): ServiceResult<EscalationResult> => ({
    status: "ok",
    data: {
      ticketRef,
      reasonCode,
      priority,
      alreadyOpen,
      safetyInstruction: reasonCode === "safety" ? SAFETY_INSTRUCTION : null,
    },
  });

  return withAccountLock(deps, accountId, async (tx) => {
    const [open] = await tx
      .select({ ref: tickets.ref, priority: tickets.priority })
      .from(tickets)
      .where(
        and(
          eq(tickets.accountId, accountId),
          eq(tickets.conversationId, conversationId),
          eq(tickets.reasonCode, reasonCode),
          eq(tickets.escalated, true),
          ne(tickets.status, "resolved"),
        ),
      );
    if (open) return done(open.ref, open.priority, true);

    const priority = escalationPriority(reasonCode);
    const [ticket] = await tx
      .insert(tickets)
      .values({
        accountId,
        conversationId,
        type: escalationTicketType(reasonCode),
        priority,
        escalated: true,
        reasonCode,
        aiSummary: summary,
        recommendedAction,
      })
      .returning({ id: tickets.id, ref: tickets.ref });
    await tx
      .update(conversations)
      .set({ status: "escalated" })
      .where(and(eq(conversations.id, conversationId), eq(conversations.accountId, accountId)));
    await tx
      .insert(ticketEvents)
      .values({ ticketId: ticket!.id, actorRole: "agent", kind: "escalated" });
    await tx.insert(auditLog).values({
      actorRole: "agent",
      actorId: accountNo,
      action: "escalated",
      target: ticket!.ref,
      detail: { ticketId: ticket!.id, reasonCode },
    });
    return done(ticket!.ref, priority, false);
  });
}
