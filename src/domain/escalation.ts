/** docs/BUSINESS_RULES.md "Escalation reason codes and priority". Code sets priority, never the model. */
export const REASON_CODES = [
  "safety",
  "security",
  "account_suspended",
  "billing_dispute",
  "refund_request",
  "cancellation",
  "collection_dispute",
  "data_unavailable",
  "customer_request",
  "service_change",
  "uncertain",
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];
export type Priority = "low" | "normal" | "high" | "urgent";
export type EscalationTicketType =
  | "collection_dispute"
  | "billing_dispute"
  | "service_change"
  | "general";

const RULES: Record<ReasonCode, { priority: Priority; ticketType: EscalationTicketType }> = {
  safety: { priority: "urgent", ticketType: "general" },
  security: { priority: "high", ticketType: "general" },
  account_suspended: { priority: "high", ticketType: "general" },
  billing_dispute: { priority: "high", ticketType: "billing_dispute" },
  refund_request: { priority: "high", ticketType: "billing_dispute" },
  cancellation: { priority: "high", ticketType: "service_change" },
  collection_dispute: { priority: "normal", ticketType: "collection_dispute" },
  data_unavailable: { priority: "normal", ticketType: "general" },
  customer_request: { priority: "normal", ticketType: "general" },
  service_change: { priority: "normal", ticketType: "service_change" },
  uncertain: { priority: "normal", ticketType: "general" },
};

export const escalationPriority = (reason: ReasonCode): Priority => RULES[reason].priority;

export const escalationTicketType = (reason: ReasonCode): EscalationTicketType =>
  RULES[reason].ticketType;

export const SAFETY_INSTRUCTION = "If anyone is in danger, call emergency services now.";
