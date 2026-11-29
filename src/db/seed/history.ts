import type {
  capabilityFlags,
  conversations,
  feedback,
  messages,
  ticketEvents,
  tickets,
} from "../schema.ts";
import { addDays } from "../../domain/calendar.ts";
import type { AccountBundle, StopRow } from "./accounts.ts";
import { seedId, type Rng } from "./random.ts";
import { at, SEED_CREATED_AT, SEED_START, SEED_TODAY } from "./reference.ts";

/**
 * Synthetic history for dashboards: 600 conversations flagged `synthetic`, all on background
 * accounts so personas start clean. No model_runs or tool_calls: no model ran, and invented
 * cost or latency would look like a measurement.
 */

const TOTAL = 600;
const HOUR_MS = 3_600_000;

type TicketRow = typeof tickets.$inferInsert & { id: string; ref: string };
export type History = {
  conversations: (typeof conversations.$inferInsert & { id: string })[];
  messages: (typeof messages.$inferInsert)[];
  tickets: TicketRow[];
  ticketEvents: (typeof ticketEvents.$inferInsert)[];
  feedback: (typeof feedback.$inferInsert)[];
};

/** docs/GOVERNANCE.md "Capability flags". Everything starts enabled. */
export const CAPABILITY_FLAGS: (typeof capabilityFlags.$inferInsert)[] = [
  "schedule", "status", "tickets", "bulk", "billing", "knowledge", "chat",
].map((name) => ({ name, enabled: true, updatedBy: "seed", createdAt: SEED_CREATED_AT }));

type Plan = {
  accountId: string;
  createdAt: Date;
  category: string;
  ask: string;
  reply: string;
  ticket?: Pick<TicketRow, "type" | "serviceDate" | "feeCents" | "reasonCode" | "priority"> & {
    escalated: boolean;
  };
};

const escalation = (
  type: TicketRow["type"],
  reasonCode: NonNullable<TicketRow["reasonCode"]>,
  priority: TicketRow["priority"],
) => ({ type, reasonCode, priority, escalated: true });

/** A conversation about a real problem stop, so tickets agree with collection_stops. */
function planFromStop(stop: StopRow, rng: Rng): Plan {
  const returnTrip = stop.status === "not_out";
  return {
    accountId: stop.accountId,
    createdAt: new Date(at(stop.serviceDate, "18:05").getTime() + rng.int(0, 13 * 60) * 60_000),
    category: "missed_pickup",
    ask: rng.pick([
      "My cart was not emptied on collection day.",
      "The truck skipped us. Can someone come back?",
      "Trash is still at the curb.",
    ]),
    reply: returnTrip
      ? "The driver recorded that the cart was not out. A paid return trip has been requested."
      : "I'm sorry about that. A recovery pickup has been requested.",
    ticket: {
      type: returnTrip ? "return_trip" : "missed_pickup",
      serviceDate: stop.serviceDate,
      feeCents: returnTrip ? 1500 : null,
      priority: "normal",
      escalated: false,
    },
  };
}

function planGeneral(accountId: string, rng: Rng): Plan {
  const createdAt = new Date(
    at(addDays(SEED_START, rng.int(0, 55)), "08:00").getTime() + rng.int(0, 11 * 60) * 60_000,
  );
  const base = { accountId, createdAt };
  const roll = rng.int(0, 99);
  if (roll < 35) {
    return {
      ...base, category: "schedule",
      ask: rng.pick(["When is my next pickup?", "Does the holiday change my pickup day?"]),
      reply: "Here is your pickup schedule, including any holiday change.",
    };
  }
  if (roll < 60) {
    const dispute = rng.chance(0.4);
    return {
      ...base, category: "billing",
      ask: dispute ? "I disagree with a charge on my bill." : "Can you explain my last invoice?",
      reply: dispute ? "A person will review this charge." : "Here are the lines on your last invoice.",
      ...(dispute ? { ticket: escalation("billing_dispute", "billing_dispute", "high") } : {}),
    };
  }
  if (roll < 78) {
    return {
      ...base, category: "container",
      ask: rng.pick(["My cart lid is broken.", "My cart has gone missing."]),
      reply: "A container request has been created.",
      ticket: { type: "container", priority: "normal", escalated: false },
    };
  }
  if (roll < 90) {
    return {
      ...base, category: "service_change",
      ask: "I would like a bigger cart.",
      reply: "A person will follow up about changing your service.",
      ticket: escalation("service_change", "service_change", "normal"),
    };
  }
  return {
    ...base, category: "other",
    ask: "I would like to talk to a person.",
    reply: "I have passed this to a person.",
    ticket: escalation("general", "customer_request", "normal"),
  };
}

export function buildHistory(background: AccountBundle[], rng: Rng): History {
  const problemStops = background
    .flatMap((b) => b.stops)
    .filter((s) => s.status === "missed" || s.status === "not_out" || s.status === "blocked")
    .filter((s) => s.serviceDate < SEED_TODAY);

  // Same account, type and day may occur for trash and recycling: keep the first
  // (the open-ticket unique index allows one).
  const seen = new Set<string>();
  const plans: Plan[] = [];
  for (const stop of problemStops) {
    const plan = planFromStop(stop, rng);
    const key = `${plan.accountId}:${plan.ticket?.type}:${stop.serviceDate}`;
    if (seen.has(key) || plans.length >= 240) continue;
    seen.add(key);
    plans.push(plan);
  }
  while (plans.length < TOTAL) plans.push(planGeneral(rng.pick(background).account.id, rng));
  plans.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const out: History = { conversations: [], messages: [], tickets: [], ticketEvents: [], feedback: [] };
  const recent = at(addDays(SEED_TODAY, -4), "00:00");

  plans.forEach((plan, i) => {
    const conversationId = seedId(`conversation:${i}`);
    const escalated = plan.ticket?.escalated ?? false;
    const status = escalated
      ? "escalated"
      : !plan.ticket && rng.chance(0.15)
        ? "abandoned"
        : "resolved";
    const later = (minutes: number) => new Date(plan.createdAt.getTime() + minutes * 60_000);

    out.conversations.push({
      id: conversationId,
      accountId: plan.accountId,
      status,
      reasonCategory: plan.category,
      resolvedConfirmed: status !== "resolved" ? null : rng.chance(0.6) ? rng.chance(0.92) : null,
      synthetic: true,
      createdAt: plan.createdAt,
    });
    out.messages.push(
      { id: seedId(`message:${i}:u`), conversationId, role: "user", content: plan.ask, createdAt: plan.createdAt },
      { id: seedId(`message:${i}:a`), conversationId, role: "assistant", content: plan.reply, createdAt: later(1) },
    );

    if (plan.ticket) {
      const n = out.tickets.length + 1;
      const id = seedId(`ticket:${n}`);
      const open = plan.createdAt >= recent;
      out.tickets.push({
        id,
        ref: `GD-T-${String(n).padStart(6, "0")}`,
        accountId: plan.accountId,
        conversationId,
        ...plan.ticket,
        status: open ? (rng.chance(0.4) ? "in_progress" : "open") : "resolved",
        createdAt: later(2),
      });
      out.ticketEvents.push({
        id: seedId(`event:${n}:created`), ticketId: id,
        actorRole: escalated ? "agent" : "customer",
        kind: "created", note: null, createdAt: later(2),
      });
      if (!open) {
        out.ticketEvents.push({
          id: seedId(`event:${n}:resolved`), ticketId: id, actorRole: "staff",
          kind: "resolved", note: null,
          createdAt: new Date(plan.createdAt.getTime() + rng.int(4, 72) * HOUR_MS),
        });
      }
    }

    if (status !== "abandoned" && rng.chance(0.45)) {
      const solved = rng.chance(escalated ? 0.5 : 0.85);
      out.feedback.push({
        id: seedId(`feedback:${i}`), conversationId,
        rating: solved ? rng.int(4, 5) : rng.int(1, 3),
        solved, comment: null, createdAt: later(5),
      });
    }
  });
  return out;
}
