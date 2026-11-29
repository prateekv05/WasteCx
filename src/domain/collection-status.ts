/** docs/BUSINESS_RULES.md "Collection status decisions". First matching rule wins. Pure. */
import { instantAt, localDateIn } from "../lib/clock.ts";
import { nextBusinessDay } from "./calendar.ts";
import type { ReasonCode } from "./escalation.ts";
import { isWithinReportWindow, reportWindowCloses } from "./report-window.ts";
import type { StopFact } from "./schedule.ts";

export type DecisionCode =
  | "account_suspended"
  | "status_unavailable"
  | "delayed"
  | "not_yet_due"
  | "window_passed"
  | "report_missed"
  | "offer_return_trip"
  | "confirm_access"
  | "contaminated"
  | "completed";

export type Escalation = { mode: "required" | "offered" | "if_disputed"; reason: ReasonCode };

export type CollectionDecision = {
  code: DecisionCode;
  /** The only ticket a customer may prepare for this stop. */
  ticketKind: "missed_pickup" | "return_trip" | null;
  escalation: Escalation | null;
  windowClosesAt: Date | null;
  recoveryDate: string | null;
  feeCents: number | null;
};

export type CollectionInput = {
  accountStatus: "active" | "suspended";
  /** Null when dispatch has no row for the stop. */
  stop: StopFact | null;
  now: Date;
  district: { timeZone: string; reportWindowHours: number; returnTripFeeCents: number };
  holidays: readonly string[];
};

function decision(code: DecisionCode, rest: Partial<CollectionDecision> = {}): CollectionDecision {
  return {
    code,
    ticketKind: null,
    escalation: null,
    windowClosesAt: null,
    recoveryDate: null,
    feeCents: null,
    ...rest,
  };
}

const required = (reason: ReasonCode): Escalation => ({ mode: "required", reason });
const IF_DISPUTED: Escalation = { mode: "if_disputed", reason: "collection_dispute" };
/** Whenever the status cannot be confirmed, a person has to look. */
export const DATA_UNAVAILABLE: Escalation = required("data_unavailable");

export function decideCollectionStatus(input: CollectionInput): CollectionDecision {
  const { accountStatus, stop, now, district, holidays } = input;
  if (accountStatus === "suspended") {
    return decision("account_suspended", { escalation: required("account_suspended") });
  }
  const unavailable = decision("status_unavailable", { escalation: DATA_UNAVAILABLE });
  if (!stop) return unavailable;

  const serviceDay = stop.newDate ?? stop.serviceDate;
  switch (stop.status) {
    case "unknown":
      return unavailable;
    case "pending":
    case "delayed":
      // Still open after 18:00 on its service day: we no longer know what happened.
      if (now > instantAt(serviceDay, "18:00", district.timeZone)) return unavailable;
      return decision(stop.status === "delayed" ? "delayed" : "not_yet_due");
    case "contaminated":
      return decision("contaminated", { escalation: IF_DISPUTED });
    case "completed":
      return decision("completed", { escalation: IF_DISPUTED });
    case "missed":
    case "not_out":
    case "blocked": {
      const windowClosesAt = reportWindowCloses(serviceDay, district.reportWindowHours, district.timeZone);
      if (!isWithinReportWindow(now, windowClosesAt)) {
        return decision("window_passed", {
          windowClosesAt,
          escalation: { mode: "offered", reason: "customer_request" },
        });
      }
      if (stop.status === "missed") {
        return decision("report_missed", {
          windowClosesAt,
          ticketKind: "missed_pickup",
          recoveryDate: nextBusinessDay(localDateIn(now, district.timeZone), holidays),
        });
      }
      if (stop.status === "not_out") {
        return decision("offer_return_trip", {
          windowClosesAt,
          ticketKind: "return_trip",
          feeCents: district.returnTripFeeCents,
        });
      }
      return decision("confirm_access", { windowClosesAt, ticketKind: "missed_pickup" });
    }
  }
}
