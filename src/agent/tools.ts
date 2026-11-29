/**
 * The tools the model can call. Each one closes over the signed-in session, so scope never
 * comes from model input, and each only calls a service, where the rules are enforced.
 */
import { tool, type ToolSet } from "ai";
import type { z } from "zod";
import { DATA_UNAVAILABLE } from "../domain/collection-status.ts";
import type { CustomerSession } from "../lib/session.ts";
import { getAccountSummary } from "../services/account.ts";
import { prepareServiceTicket } from "../services/actions.ts";
import { getCollectionStatus } from "../services/collection.ts";
import type { ServiceDeps } from "../services/context.ts";
import { escalate } from "../services/escalations.ts";
import { getSchedule } from "../services/schedule.ts";
import { toolInputSchemas as schemas, type ToolName } from "./tool-schemas.ts";

export type ToolContext = {
  session: CustomerSession;
  conversationId: string;
  deps: ServiceDeps;
};

const INVALID = { status: "refused", reason: "invalid_input" } as const;
const UNAVAILABLE = { status: "unavailable" } as const;
/** The rules decide what an unknown pickup status requires, not the model. */
const STATUS_UNAVAILABLE = { ...UNAVAILABLE, escalation: DATA_UNAVAILABLE };

/** Every tool call passes through here; prompt 05 adds the tool-call log at this point. */
function run<S extends z.ZodType, R, F = typeof UNAVAILABLE>(
  name: ToolName,
  schema: S,
  call: (input: z.output<S>) => Promise<R>,
  failed: F = UNAVAILABLE as F,
) {
  return async (input: unknown) => {
    // The SDK validates model calls; this covers any other caller.
    const parsed = schema.safeParse(input);
    if (!parsed.success) return INVALID;
    try {
      return await call(parsed.data);
    } catch (error) {
      // Class only: error messages can carry queries, values or connection details.
      const kind = error instanceof Error ? error.constructor.name : "unknown";
      console.error("tool failed:", name, kind);
      return failed;
    }
  };
}

export function createTools({ session, conversationId, deps }: ToolContext) {
  return {
    get_account_summary: tool({
      description: "The signed-in customer's name, account status, balance and monthly prices.",
      inputSchema: schemas.get_account_summary,
      execute: run("get_account_summary", schemas.get_account_summary, () =>
        getAccountSummary(session, deps),
      ),
    }),
    get_schedule: tool({
      description: "Upcoming pickup dates, with the reason for any holiday shift or delay.",
      inputSchema: schemas.get_schedule,
      execute: run("get_schedule", schemas.get_schedule, (input) =>
        getSchedule(session, deps, input),
      ),
    }),
    get_collection_status: tool({
      description:
        "What happened to a pickup on one date, and which action the rules allow. " +
        "Without a date: today if it is a pickup day, otherwise the most recent one.",
      inputSchema: schemas.get_collection_status,
      execute: run(
        "get_collection_status",
        schemas.get_collection_status,
        async (input) => {
          const result = await getCollectionStatus(session, deps, input);
          return result.status === "unavailable" ? STATUS_UNAVAILABLE : result;
        },
        STATUS_UNAVAILABLE,
      ),
    }),
    prepare_service_ticket: tool({
      description:
        "Prepares a ticket request for the customer to confirm. It creates no ticket: " +
        "the customer must press Confirm.",
      inputSchema: schemas.prepare_service_ticket,
      execute: run("prepare_service_ticket", schemas.prepare_service_ticket, (input) =>
        prepareServiceTicket(session, deps, conversationId, input),
      ),
    }),
    escalate_to_human: tool({
      description: "Hands this conversation to a staff member and returns the ticket reference.",
      inputSchema: schemas.escalate_to_human,
      execute: run("escalate_to_human", schemas.escalate_to_human, (input) =>
        escalate(session, deps, conversationId, input),
      ),
    }),
  } satisfies ToolSet;
}
