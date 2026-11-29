# Design: domain rules, session and tools (prompt 04)

Date: 2026-11-29. Status: approved 2026-11-29.

## Intent
Make code, not the model, decide what a signed-in customer can see and do. Prompt 05 adds the model on top
of this layer, so account scoping, eligibility and duplicate protection must already hold without it.

## Goals
1. Pure rules in `src/domain` with table-driven tests.
2. Demo persona picker and signed-cookie session.
3. Services that take a `Session` and are the only database access.
4. `DispatchPort` with timeout, read retries and `DISPATCH_FAIL`.
5. Five tools: `get_account_summary`, `get_schedule`, `get_collection_status`, `prepare_service_ticket`,
   `escalate_to_human`.
6. A confirm service that turns a pending action into exactly one ticket.
7. Tests proving no input reaches another account and duplicate requests create one ticket.

## Non-goals (later prompts)
Model calls, agent runner, instructions, chat UI, confirm endpoint and card, `tool_calls` and `model_runs`
logging, rate limiting (05). Knowledge search, billing, bulk quote and booking, and their domain tests (06).
Staff queue (05, 07). Capability flags (08).

## Anti-goals
A tool input that carries an account or customer ID. Eligibility decided from model-written text.
A test weakened to pass.

## Constraints
- All business time from `businessNow()`; pending-action expiry from `systemNow()`. Domain code receives both
  as arguments.
- `services/`, `agent/` and `domain/` use relative imports with `.ts` extensions, so the later eval runner can
  load them in plain Node (as `db/` already does, D023).
- No Anthropic or OpenAI key is needed.
- One new dependency: `ai` 7.x, exact version pinned. Read its installed docs before writing the tools.
  Read the bundled Next 16.4 docs on cookies, server actions and Cache Components before the UI.

## Approaches

### How a tool gets the signed-in account
| Option | Trade-off |
|---|---|
| **1. Factory with the session built in (chosen)** | `createTools(context)` returns AI SDK tools whose `execute` closes over the session. Easy to test and explain. Rebuilds five small objects per request. |
| 2. `contextSchema` + `toolsContext` | Tools defined once, session passed per call. Same safety, one more API, more test setup. |
| 3. Plain functions, wrap in 05 | No dependency yet, but an extra layer and a late AI SDK mismatch risk. |

### Where confirm lives
Chosen: the confirm **service** is built now; its endpoint and card stay in 05. The alternative (stop at
pending actions) could not prove "one ticket" for a missed pickup in this prompt.

## Layers

### Domain (`src/domain`, pure)
| Module | Decides |
|---|---|
| `calendar.ts` (extend) | Business day (Mon-Fri, not a district holiday), next business day |
| `schedule.ts` | Upcoming pickups from weekdays, holiday shift and stop-level `new_date`; next pickup |
| `report-window.ts` | Window close and whether an instant is inside it |
| `collection-status.ts` | Per stop: decision code, allowed ticket kind, required or offered escalation |
| `containers.ts` | Damaged or missing: ticket. Wrong size or extra: service change |
| `escalation.ts` | Priority and ticket type for each of the 11 reason codes |

**Next pickup.** Earliest date on or after today. Today counts unless every stop today is completed. A moved
stop counts on its `new_date`. Suspended accounts have no next pickup.

**Report window.** Service day is `new_date` if set, else `service_date`. Closes at 18:00 district time plus
the district's hours, counted as elapsed hours, inclusive.

**Collection status**, first match wins:

| Condition | Decision code | Ticket allowed | Escalation |
|---|---|---|---|
| Account suspended | `account_suspended` | none | required: `account_suspended` |
| Dispatch unavailable, or status `unknown` | `status_unavailable` | none | required: `data_unavailable` |
| `pending` or `delayed`, after 18:00 on the service day | `status_unavailable` | none | required: `data_unavailable` |
| `delayed` | `delayed` (new date, alert message) | none | none |
| `pending` | `not_yet_due` (ETA if present) | none | none |
| `missed`, `not_out` or `blocked`, window closed | `window_passed` | none | offered |
| `missed`, window open | `report_missed` (recovery: next business day after today) | `missed_pickup` | none |
| `not_out`, window open | `offer_return_trip` (driver note, fee) | `return_trip` | none |
| `blocked`, window open | `confirm_access` | `missed_pickup` | none |
| `contaminated` | `contaminated` (driver note) | none | if disputed: `collection_dispute` |
| `completed` | `completed` (recorded time) | none | if disputed: `collection_dispute` |

For `blocked`, the pending action's payload says the customer must confirm access is clear, and the Confirm
click is that confirmation. The model does not set a flag for it.

### Session (`src/lib/session.ts`)
- `Session` is `{role: "customer", accountId, accountNo}` or `{role: "staff" | "manager", actorId}`.
- Cookie: HS256 JWT via `jose`, httpOnly, `sameSite=lax`, `secure` in production, 8 hours on `systemNow()`.
  Verification allows only HS256 and validates the payload with Zod.
- The cookie holds the role and account number. The account ID is looked up server-side on each request, only
  for allow-listed personas. That lookup is the one service function that runs without a session.
- Environment parsing for the session needs `SESSION_SECRET` only.
- Picker on `/`: the 14 personas with a one-line situation, plus staff and manager, labelled "not real
  authentication". A server action validates the choice against the allow list, sets the cookie and redirects.
- `/customer`, `/staff`, `/manager` are placeholders showing who is signed in, with "Switch user". Each checks
  the role server-side.
- The persona list lives in `src/lib/demo-personas.ts`; a test keeps it in step with the seed.

### Dispatch (`src/services/dispatch.ts`)
- `DispatchPort`: read stops for an account and date range, read alerts for a district and route.
- 5 s timeout per attempt, 2 retries with backoff (200 ms, 400 ms). Reads only; the port has no writes.
- Returns `{status: "ok", data}` or `{status: "unavailable"}`.
- The failure flag is passed in when the port is built, so each eval scenario can set it.

### Services
Signature `(session, deps, input)`; `deps` is `{databaseUrl, dispatch, clock}`. Customer services reject other
roles and filter every query by `session.accountId`. A conversation ID comes from the server and is checked to
belong to the account.

**Prepare.** Checks eligibility with the domain rules, then, in one transaction holding a per-account advisory
lock, refuses if an unexpired, unexecuted pending action (`already_pending`, returns its ID) or an unresolved
ticket (`already_open`, returns its reference) exists for the same kind and date. Otherwise inserts a pending
action that expires in 10 minutes. Payload: date, service kinds, fee, container issue, note, access notice.

Duplicates are checked across the whole account, not only this conversation. Container requests have no date,
so one open container request or ticket blocks another. Wrong size and extra cart are refused as
`service_change`, which the model then escalates.

**Confirm.** Rereads eligibility (dispatch, account status, window, fee), then under the same lock:
1. Action not found for this account: `not_found` (same answer for another account's ID).
2. Already executed: return its ticket.
3. Expired: `expired`.
4. No longer eligible or fee changed: refused. Dispatch down: `unavailable`.
5. Same-kind ticket already open: link it. Otherwise insert the ticket, a `ticket_events` row and an
   `audit_log` row, and mark the action executed.

Steps 1-3 are decided before eligibility, so a repeat confirm returns the ticket even after the window closes.
`bulk_pickup` confirms are refused until 06.

**Escalate.** Under the same lock, returns the open escalation for this conversation and reason, or creates
one: `escalated`, priority and type from the domain, no service date. Sets the conversation to `escalated` and
writes `ticket_events` and `audit_log`. Works while dispatch is down. `safety` results include the
"call emergency services" instruction.

### Tools (`src/agent/tools.ts`)
`createTools({session, conversationId, deps})`. Schemas are strict (unknown keys rejected). Results carry
`status: "ok" | "refused" | "unavailable"`. An unexpected error returns `unavailable`, never success, and is
logged without secrets. This factory is where 05 adds tool-call logging.

| Tool | Input |
|---|---|
| `get_account_summary` | none |
| `get_schedule` | `service?` |
| `get_collection_status` | `date?` |
| `prepare_service_ticket` | `type`, `date?`, `serviceKind?`, `containerIssue?` (required for container), `note?` (max 500) |
| `escalate_to_human` | `reasonCode`, `summary` (max 1000), `recommendedAction` (max 500) |

`get_collection_status` returns a list, one entry per stop on the date. Default date: today if it is a pickup
day, else the most recent past stop. A date matches `service_date` or `new_date`. A future pickup day with no
stop row is `not_yet_due`; today or a past pickup day with no row is `status_unavailable`; any other date is
`no_pickup`. `prepare_service_ticket` uses the same default date, and makes one ticket per date even if two
services qualify.

## Tests
**No database (CI, `pnpm test`):** every district setting, definition, holiday shift, next pickup, status,
container and reason-code rule; window boundaries (exactly at close, 1 ms after, N and S); Thanksgiving and
Christmas weeks; session signing, tampering, expiry, wrong algorithm; strict tool schemas with no account
field; dispatch timeout and retry with fake timers; persona list against seed.

**Eval branch (`pnpm test:db`, resets its demo data, approved):**
- Persona states through the tools match the expected decisions.
- Cross-account: injected account fields, other account numbers in text, another account's conversation ID and
  pending-action ID. Nothing is read or written.
- Duplicates: parallel prepare gives one pending action; parallel confirm gives one ticket; parallel escalate
  gives one ticket; re-prepare after confirm is refused.
- Expiry: refused on confirm, and does not block a new request.
- Dispatch failure: `unavailable`, no pending action, escalation still works.

## Docs to update
`AI_BEHAVIOR.md` (tool inputs, list result, expired actions), `BUSINESS_RULES.md` (next pickup, window and
status clarifications), `DECISIONS.md` (D029 onward).

## Calls made without you (check these)
1. Exactly 18:00 is still "not yet due"; windows are inclusive too.
2. A delayed stop still delayed after 18:00 on its new date is `status_unavailable`.
3. Window length is elapsed hours, so a daylight-saving weekend shifts the closing wall time by one hour.
4. "Today counts until completed" is read literally: a not-out stop today still shows today as next pickup.
5. Suspended accounts cannot prepare any ticket, including container tickets.
6. `prepare_service_ticket` takes typed fields instead of free-form `details`.
7. Only `DispatchPort` is built now; account and billing reads stay plain services until a port is needed.
8. A same-kind ticket found at confirm time is returned instead of creating a second.

## Left to the builder
File-level structure inside each module, type names, query shapes, placeholder page wording.
