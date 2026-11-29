/**
 * What the model may send. Strict objects: an unknown key such as `accountId` fails the whole
 * call, and no schema has a field that names an account, customer or conversation.
 */
import { z } from "zod";
import { REASON_CODES } from "../domain/escalation.ts";

const serviceKind = z.enum(["trash", "recycling"]);
const date = z.iso.date().describe("A calendar date as YYYY-MM-DD.");
const text = (max: number) => z.string().trim().min(1).max(max);

export const toolInputSchemas = {
  get_account_summary: z.strictObject({}),
  get_schedule: z.strictObject({ service: serviceKind.optional() }),
  get_collection_status: z.strictObject({ date: date.optional() }),
  prepare_service_ticket: z.strictObject({
    type: z.enum(["missed_pickup", "return_trip", "container"]),
    date: date.optional(),
    serviceKind: serviceKind.optional(),
    containerIssue: z
      .enum(["damaged", "missing", "wrong_size", "extra"])
      .optional()
      .describe("Required when type is container."),
    note: text(500).optional().describe("What the customer reported."),
  }),
  escalate_to_human: z.strictObject({
    reasonCode: z.enum(REASON_CODES),
    summary: text(1000).describe("What happened, for the staff member."),
    recommendedAction: text(500),
  }),
};

export type ToolName = keyof typeof toolInputSchemas;
