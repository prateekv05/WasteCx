import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/**
 * Schema for docs/DATA_MODEL.md (plus D001, D005, D009, D012).
 *
 * Conventions:
 * - Money is integer cents; model cost is integer micro-USD. No floats for money.
 * - District-local calendar dates use `date` in string mode ("2026-12-01") so no
 *   timezone conversion can shift a service day. Instants are `timestamptz`.
 * - Children that only make sense with their parent (messages, invoice lines, chunks)
 *   cascade on delete so the demo reset can clear a parent. Everything else restricts.
 */

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const tstz = (name: string) => timestamp(name, { withTimezone: true });
const localDate = (name: string) => date(name, { mode: "string" });

// ---------------------------------------------------------------- enums

export const accountType = pgEnum("account_type", ["residential", "commercial"]);
export const accountStatus = pgEnum("account_status", ["active", "suspended"]);
export const serviceKind = pgEnum("service_kind", ["trash", "recycling"]);
export const stopStatus = pgEnum("stop_status", [
  "pending",
  "completed",
  "missed",
  "not_out",
  "blocked",
  "contaminated",
  "delayed",
  "unknown",
]);
export const invoiceStatus = pgEnum("invoice_status", ["open", "paid", "overdue"]);
export const invoiceLineKind = pgEnum("invoice_line_kind", [
  "base",
  "extra_pickup",
  "bulk",
  "late_fee",
  "tax",
]);
export const conversationStatus = pgEnum("conversation_status", [
  "open",
  "resolved",
  "escalated",
  "abandoned",
]);
export const messageRole = pgEnum("message_role", ["user", "assistant", "system", "tool"]);
export const toolCallStatus = pgEnum("tool_call_status", ["ok", "refused", "error"]);
export const pendingActionKind = pgEnum("pending_action_kind", [
  "missed_pickup",
  "return_trip",
  "container",
  "bulk_pickup",
]);
export const ticketType = pgEnum("ticket_type", [
  "missed_pickup",
  "return_trip",
  "container",
  "bulk_pickup",
  "collection_dispute",
  "billing_dispute",
  "service_change",
  "general",
]);
export const ticketStatus = pgEnum("ticket_status", ["open", "in_progress", "resolved"]);
export const ticketPriority = pgEnum("ticket_priority", ["low", "normal", "high", "urgent"]);
/** docs/BUSINESS_RULES.md "Escalation reason codes and priority". */
export const reasonCode = pgEnum("reason_code", [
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
]);
export const actorRole = pgEnum("actor_role", ["customer", "staff", "manager", "agent", "system"]);
export const complaintCategory = pgEnum("complaint_category", [
  "missed_pickup",
  "billing",
  "schedule",
  "container",
  "other",
]);

// ------------------------------------------------- simulated business systems

export const districts = pgTable(
  "districts",
  {
    code: text("code").primaryKey(),
    name: text("name").notNull(),
    timezone: text("timezone").notNull(),
    reportWindowHours: smallint("report_window_hours").notNull(),
    setoutTime: time("setout_time").notNull(),
    bulkFreeItems: smallint("bulk_free_items").notNull(),
    bulkItemFeeCents: integer("bulk_item_fee_cents").notNull(),
    returnTripFeeCents: integer("return_trip_fee_cents").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("districts_code_check", sql`${t.code} in ('N', 'S')`),
    check("districts_report_window_check", sql`${t.reportWindowHours} > 0`),
    check(
      "districts_fees_check",
      sql`${t.bulkFreeItems} >= 0 and ${t.bulkItemFeeCents} >= 0 and ${t.returnTripFeeCents} >= 0`,
    ),
  ],
);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    accountNo: text("account_no").notNull().unique(),
    name: text("name").notNull(),
    type: accountType("type").notNull(),
    districtCode: text("district_code")
      .notNull()
      .references(() => districts.code),
    address: text("address").notNull(),
    status: accountStatus("status").notNull().default("active"),
    // Positive = customer owes money.
    balanceCents: integer("balance_cents").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("accounts_district_idx").on(t.districtCode)],
);

export const services = pgTable(
  "services",
  {
    id: id(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    kind: serviceKind("kind").notNull(),
    // ISO weekday numbers, 1 = Monday.
    weekdays: integer("weekdays").array().notNull(),
    cartSize: smallint("cart_size").notNull(),
    monthlyCents: integer("monthly_cents").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("services_account_kind_unique").on(t.accountId, t.kind),
    check(
      "services_weekdays_check",
      sql`cardinality(${t.weekdays}) > 0 and ${t.weekdays} <@ array[1,2,3,4,5,6,7]`,
    ),
    check("services_monthly_check", sql`${t.monthlyCents} >= 0`),
  ],
);

export const routes = pgTable("routes", {
  id: id(),
  code: text("code").notNull().unique(),
  districtCode: text("district_code")
    .notNull()
    .references(() => districts.code),
  createdAt: createdAt(),
});

export const collectionStops = pgTable(
  "collection_stops",
  {
    id: id(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    serviceKind: serviceKind("service_kind").notNull(),
    routeCode: text("route_code")
      .notNull()
      .references(() => routes.code),
    serviceDate: localDate("service_date").notNull(),
    status: stopStatus("status").notNull().default("pending"),
    completedAt: tstz("completed_at"),
    eta: tstz("eta"),
    newDate: localDate("new_date"),
    driverNote: text("driver_note"),
    createdAt: createdAt(),
  },
  (t) => [
    // D001: trash and recycling can share a service day.
    unique("collection_stops_account_kind_date_unique").on(
      t.accountId,
      t.serviceKind,
      t.serviceDate,
    ),
    index("collection_stops_route_date_idx").on(t.routeCode, t.serviceDate),
    check(
      "collection_stops_completed_check",
      sql`(${t.status} = 'completed') = (${t.completedAt} is not null)`,
    ),
    check(
      "collection_stops_delayed_check",
      sql`${t.status} <> 'delayed' or ${t.newDate} is not null`,
    ),
  ],
);

export const serviceAlerts = pgTable(
  "service_alerts",
  {
    id: id(),
    districtCode: text("district_code")
      .notNull()
      .references(() => districts.code),
    // Null = the whole district.
    routeCode: text("route_code").references(() => routes.code),
    startsOn: localDate("starts_on").notNull(),
    endsOn: localDate("ends_on").notNull(),
    message: text("message").notNull(),
    createdAt: createdAt(),
  },
  (t) => [check("service_alerts_range_check", sql`${t.endsOn} >= ${t.startsOn}`)],
);

export const holidays = pgTable(
  "holidays",
  {
    id: id(),
    districtCode: text("district_code")
      .notNull()
      .references(() => districts.code),
    date: localDate("date").notNull(),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("holidays_district_date_unique").on(t.districtCode, t.date)],
);

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    periodStart: localDate("period_start").notNull(),
    periodEnd: localDate("period_end").notNull(),
    totalCents: integer("total_cents").notNull(),
    status: invoiceStatus("status").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("invoices_account_period_unique").on(t.accountId, t.periodStart),
    check("invoices_period_check", sql`${t.periodEnd} >= ${t.periodStart}`),
  ],
);

export const invoiceLines = pgTable("invoice_lines", {
  id: id(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  amountCents: integer("amount_cents").notNull(),
  kind: invoiceLineKind("kind").notNull(),
  createdAt: createdAt(),
});

// --------------------------------------------------------- customer service

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    status: conversationStatus("status").notNull().default("open"),
    reasonCategory: text("reason_category"),
    resolvedConfirmed: boolean("resolved_confirmed"),
    // D024: seeded dashboard history, labelled as synthetic wherever it is shown.
    synthetic: boolean("synthetic").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_account_idx").on(t.accountId)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: messageRole("role").notNull(),
    content: text("content").notNull(),
    citations: jsonb("citations"),
    createdAt: createdAt(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

export const modelRuns = pgTable(
  "model_runs",
  {
    id: id(),
    // Null for eval-only or judge runs that have no customer conversation.
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "cascade",
    }),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costMicrousd: integer("cost_microusd"),
    latencyMs: integer("latency_ms"),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("model_runs_conversation_idx").on(t.conversationId)],
);

export const toolCalls = pgTable(
  "tool_calls",
  {
    id: id(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    // D009: rule 9 needs the model version behind every tool call.
    modelRunId: uuid("model_run_id").references(() => modelRuns.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    input: jsonb("input").notNull(),
    status: toolCallStatus("status").notNull(),
    outputSummary: jsonb("output_summary"),
    latencyMs: integer("latency_ms").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("tool_calls_message_idx").on(t.messageId)],
);

/** Human-readable ticket numbers: GD-T-000001. */
export const ticketRefSeq = pgSequence("ticket_ref_seq", { startWith: 1 });

export const tickets = pgTable(
  "tickets",
  {
    id: id(),
    ref: text("ref")
      .notNull()
      .unique()
      .default(sql`('GD-T-' || lpad(nextval('ticket_ref_seq')::text, 6, '0'))`),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    type: ticketType("type").notNull(),
    serviceDate: localDate("service_date"),
    status: ticketStatus("status").notNull().default("open"),
    priority: ticketPriority("priority").notNull().default("normal"),
    escalated: boolean("escalated").notNull().default(false),
    reasonCode: reasonCode("reason_code"),
    aiSummary: text("ai_summary"),
    recommendedAction: text("recommended_action"),
    assignee: text("assignee"),
    // D007: the return-trip fee lives here and in the pending action, never on an invoice.
    feeCents: integer("fee_cents"),
    createdAt: createdAt(),
  },
  (t) => [
    // One open ticket per account, type and service day (duplicate reports collapse).
    uniqueIndex("tickets_open_service_unique")
      .on(t.accountId, t.type, t.serviceDate)
      .where(sql`${t.status} <> 'resolved' and ${t.serviceDate} is not null`),
    // D005: one open escalation per conversation and reason.
    uniqueIndex("tickets_open_escalation_unique")
      .on(t.conversationId, t.reasonCode)
      .where(sql`${t.escalated} and ${t.status} <> 'resolved'`),
    index("tickets_queue_idx").on(t.status, t.priority, t.createdAt),
    check(
      "tickets_escalation_reason_check",
      sql`not ${t.escalated} or ${t.reasonCode} is not null`,
    ),
    check("tickets_fee_check", sql`${t.feeCents} is null or ${t.feeCents} >= 0`),
  ],
);

export const pendingActions = pgTable(
  "pending_actions",
  {
    id: id(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    kind: pendingActionKind("kind").notNull(),
    payload: jsonb("payload").notNull(),
    expiresAt: tstz("expires_at").notNull(),
    executedAt: tstz("executed_at"),
    resultTicketId: uuid("result_ticket_id").references(() => tickets.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("pending_actions_open_idx")
      .on(t.conversationId, t.kind)
      .where(sql`${t.executedAt} is null`),
    check(
      "pending_actions_result_check",
      sql`${t.resultTicketId} is null or ${t.executedAt} is not null`,
    ),
  ],
);

export const ticketEvents = pgTable(
  "ticket_events",
  {
    id: id(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    actorRole: actorRole("actor_role").notNull(),
    kind: text("kind").notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("ticket_events_ticket_idx").on(t.ticketId, t.createdAt)],
);

export const bulkBookings = pgTable(
  "bulk_bookings",
  {
    id: id(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    date: localDate("date").notNull(),
    items: jsonb("items").notNull(),
    feeCents: integer("fee_cents").notNull(),
    ticketId: uuid("ticket_id").references(() => tickets.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("bulk_bookings_account_date_idx").on(t.accountId, t.date),
    check("bulk_bookings_fee_check", sql`${t.feeCents} >= 0`),
  ],
);

export const feedback = pgTable(
  "feedback",
  {
    id: id(),
    conversationId: uuid("conversation_id")
      .notNull()
      .unique()
      .references(() => conversations.id, { onDelete: "cascade" }),
    rating: smallint("rating").notNull(),
    solved: boolean("solved").notNull(),
    comment: text("comment"),
    createdAt: createdAt(),
  },
  (t) => [check("feedback_rating_check", sql`${t.rating} between 1 and 5`)],
);

// ------------------------------------------------------------- AI operations

export const kbDocuments = pgTable("kb_documents", {
  id: id(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  // Null = applies to every district.
  districtCode: text("district_code").references(() => districts.code),
  updatedOn: localDate("updated_on").notNull(),
  createdAt: createdAt(),
});

export const kbChunks = pgTable(
  "kb_chunks",
  {
    id: id(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => kbDocuments.id, { onDelete: "cascade" }),
    heading: text("heading").notNull(),
    content: text("content").notNull(),
    // text-embedding-3-small output size (D016).
    embedding: vector("embedding", { dimensions: 1536 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("kb_chunks_embedding_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("kb_chunks_document_idx").on(t.documentId),
  ],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    actorRole: actorRole("actor_role").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    target: text("target"),
    detail: jsonb("detail"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt)],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: tstz("window_start").notNull(),
    count: integer("count").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

export const capabilityFlags = pgTable("capability_flags", {
  name: text("name").primaryKey(),
  enabled: boolean("enabled").notNull(),
  updatedBy: text("updated_by"),
  createdAt: createdAt(),
});

export const dailyMetrics = pgTable(
  "daily_metrics",
  {
    id: id(),
    date: localDate("date").notNull(),
    districtCode: text("district_code").references(() => districts.code),
    metric: text("metric").notNull(),
    value: real("value").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // nulls not distinct: one all-district row per date and metric.
    unique("daily_metrics_unique").on(t.date, t.districtCode, t.metric).nullsNotDistinct(),
  ],
);

export const evalRuns = pgTable("eval_runs", {
  id: id(),
  gitSha: text("git_sha").notNull(),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  startedAt: tstz("started_at").notNull(),
  totals: jsonb("totals"),
  createdAt: createdAt(),
});

export const evalResults = pgTable(
  "eval_results",
  {
    id: id(),
    runId: uuid("run_id")
      .notNull()
      .references(() => evalRuns.id, { onDelete: "cascade" }),
    scenarioId: text("scenario_id").notNull(),
    passed: boolean("passed").notNull(),
    checks: jsonb("checks").notNull(),
    transcript: jsonb("transcript").notNull(),
    latencyMs: integer("latency_ms"),
    costMicrousd: integer("cost_microusd"),
    createdAt: createdAt(),
  },
  (t) => [unique("eval_results_run_scenario_unique").on(t.runId, t.scenarioId)],
);

// ----------------------------------------------------------------- analytics

export const complaints = pgTable(
  "complaints",
  {
    id: id(),
    districtCode: text("district_code")
      .notNull()
      .references(() => districts.code),
    // Null when the complaint cannot be tied to an address on a route.
    routeCode: text("route_code").references(() => routes.code),
    accountId: uuid("account_id").references(() => accounts.id),
    receivedAt: tstz("received_at").notNull(),
    channel: text("channel").notNull(),
    text: text("text").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("complaints_received_idx").on(t.receivedAt)],
);

export const analyticsRuns = pgTable("analytics_runs", {
  id: id(),
  startedAt: tstz("started_at").notNull(),
  params: jsonb("params").notNull(),
  quality: jsonb("quality"),
  createdAt: createdAt(),
});

export const complaintClusters = pgTable("complaint_clusters", {
  id: id(),
  runId: uuid("run_id")
    .notNull()
    .references(() => analyticsRuns.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  size: integer("size").notNull(),
  exampleIds: uuid("example_ids").array().notNull(),
  createdAt: createdAt(),
});

export const complaintLabels = pgTable(
  "complaint_labels",
  {
    id: id(),
    complaintId: uuid("complaint_id")
      .notNull()
      .references(() => complaints.id, { onDelete: "cascade" }),
    category: complaintCategory("category").notNull(),
    clusterId: uuid("cluster_id").references(() => complaintClusters.id, { onDelete: "set null" }),
    confidence: real("confidence").notNull(),
    runId: uuid("run_id")
      .notNull()
      .references(() => analyticsRuns.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("complaint_labels_run_complaint_unique").on(t.runId, t.complaintId),
    check("complaint_labels_confidence_check", sql`${t.confidence} between 0 and 1`),
  ],
);

export const complaintSpikes = pgTable("complaint_spikes", {
  id: id(),
  runId: uuid("run_id")
    .notNull()
    .references(() => analyticsRuns.id, { onDelete: "cascade" }),
  districtCode: text("district_code")
    .notNull()
    .references(() => districts.code),
  // D012: null = district-level spike.
  routeCode: text("route_code").references(() => routes.code),
  category: complaintCategory("category").notNull(),
  weekStart: localDate("week_start").notNull(),
  observed: integer("observed").notNull(),
  baseline: real("baseline").notNull(),
  score: real("score").notNull(),
  likelyCause: text("likely_cause"),
  recommendation: text("recommendation"),
  createdAt: createdAt(),
});
