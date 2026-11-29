import { describe, expect, it } from "vitest";
import { reasonCode } from "../db/schema";
import { escalationPriority, escalationTicketType, REASON_CODES } from "./escalation";

describe("escalation reasons", () => {
  it.each([
    ["safety", "urgent", "general"],
    ["security", "high", "general"],
    ["account_suspended", "high", "general"],
    ["billing_dispute", "high", "billing_dispute"],
    ["refund_request", "high", "billing_dispute"],
    ["cancellation", "high", "service_change"],
    ["collection_dispute", "normal", "collection_dispute"],
    ["data_unavailable", "normal", "general"],
    ["customer_request", "normal", "general"],
    ["service_change", "normal", "service_change"],
    ["uncertain", "normal", "general"],
  ] as const)("%s is %s priority, ticket type %s", (reason, priority, type) => {
    expect(escalationPriority(reason)).toBe(priority);
    expect(escalationTicketType(reason)).toBe(type);
  });

  it("matches the database enum exactly", () => {
    expect([...REASON_CODES]).toEqual(reasonCode.enumValues);
  });
});
