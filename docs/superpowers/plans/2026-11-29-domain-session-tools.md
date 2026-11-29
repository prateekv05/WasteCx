# Domain Rules, Session and Tools Implementation Plan (prompt 04)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Account scoping, eligibility and duplicate protection that hold without a model, exposed as five AI SDK tools.

**Architecture:** Pure rules in `src/domain` decide; services take a `Session`, are the only database access, and read dispatch through a port; `createTools` closes over the session so no tool input names an account. A confirm service turns a pending action into one ticket.

**Tech Stack:** TypeScript strict, Next.js 16.4, drizzle-orm 0.45 on Neon, Zod 4, jose, `ai` 7 (new), Vitest 5.

**Spec:** `docs/superpowers/specs/2026-11-29-domain-session-tools-design.md` (decision tables live there).

## Global Constraints

- One new dependency: `ai` 7.x, exact version pinned. No others.
- Read installed docs before writing against `ai` and Next.js (`node_modules/ai/docs`, `node_modules/next/dist/docs/`).
- `domain/`, `services/`, `agent/` and `lib/` files they load use relative imports with `.ts` extensions. `app/` and `components/` may use `@/`.
- Business time is `clock.businessNow()`; expiry and cookies use `clock.systemNow()`. Domain functions receive instants.
- Only `src/services` and `src/db` query the database. Every customer query filters by `session.accountId`.
- No Anthropic or OpenAI key may be required.
- Dispatch: 5000 ms per attempt, 2 retries, backoff 200 ms then 400 ms. Pending actions expire after 10 minutes. Session cookie `wcx_session`, HS256, 8 hours.
- DB tests (`*.dbtest.ts`) run with `ALLOW_DB_RESET=1 pnpm test:db`, only against `EVAL_DATABASE_URL` (reset approved). No `main` database writes.
- Money is integer cents. Dates are `"YYYY-MM-DD"` strings; tool outputs give instants as ISO strings.
- Commit steps run only if the developer has approved committing.

## Review Focus

1. Model sends `"2026-02-30"` or `"yesterday"` as a date: refused `invalid_input`, no throw (Task 7).
2. Cookie is garbage, or validly signed for a non-persona account: treated as signed out (Tasks 3, 5).
3. Confirm receives a non-UUID action ID (`""`, `"abc"`): `not_found`, no database error (Task 6).
4. Whitespace-only or oversized `summary` or `note`: refused `invalid_input` (Task 7).
5. Ticket requested for a future or non-pickup date: `not_eligible`, no row (Task 6).

---

### Task 1: Calendar and schedule rules

**Files:** Modify `src/domain/calendar.ts`, `src/domain/calendar.test.ts`. Create `src/domain/schedule.ts`, `schedule.test.ts`.

**Produces:**
```ts
// calendar.ts
isBusinessDay(date: string, holidays: readonly string[]): boolean
nextBusinessDay(after: string, holidays: readonly string[]): string   // strictly after
// schedule.ts
type ServiceKind = "trash" | "recycling"
type StopStatus = "pending"|"completed"|"missed"|"not_out"|"blocked"|"contaminated"|"delayed"|"unknown"
type StopFact = { serviceKind: ServiceKind; serviceDate: string; status: StopStatus; newDate: string|null;
  completedAt: Date|null; eta: Date|null; driverNote: string|null }
type ScheduledService = { kind: ServiceKind; weekdays: readonly number[] }
type Pickup = { date: string; scheduledDate: string; kind: ServiceKind; movedBy: "holiday"|"delay"|null }
type ScheduleInput = { services: readonly ScheduledService[]; holidays: readonly string[]; stops: readonly StopFact[] }
upcomingPickups(input: ScheduleInput & { from: string; days: number }): Pickup[]   // from..from+days, sorted by date then kind
nextPickups(input: ScheduleInput & { today: string }): Pickup[]   // every pickup on the earliest date; [] if none within 35 days
```
`scheduledDate` is the weekday-rule date before any shift. A stop matches a pickup by kind and shifted date; its `newDate` then wins (`movedBy: "delay"`). Start generating 14 days before `from` so moved pickups are not lost.

- [ ] **Step 1: Write failing tables.** Holidays `["2026-11-26","2026-12-25"]`.

| Case | Weekdays, today, stop today | Expected next |
|---|---|---|
| pending today | [3], 12-02, pending | 12-02 |
| completed today | [3], 12-02, completed | 12-09 |
| not out today | [3], 12-02, not_out | 12-02 |
| delayed | [3], 12-02, delayed → 12-03 | 12-03, scheduled 12-02, delay |
| Tuesday | [2], 12-02 | 12-08 |
| Friday | [5], 12-02 | 12-04 |
| commercial | [1,4], 12-02 | 12-03 |
| Christmas Friday | [5], 12-19 | 12-26, scheduled 12-25, holiday |
| shifted day is today | [5], 12-26 | 12-26 |
| Christmas Wednesday | [3], 12-21 | 12-23, null |
| Christmas Thursday | [4], 12-21 | 12-24, null |
| Saturday that week | [6], 12-24 | 12-28, holiday |
| Thanksgiving | [4], 11-26 | 11-27, holiday |
| two services | trash and recycling [3], 12-02, trash completed | recycling only, 12-02 |

Business days: 12-25 false, 12-26 false, 12-24 true; `nextBusinessDay("2026-12-24", …) === "2026-12-28"`; `nextBusinessDay("2026-12-02", …) === "2026-12-03"`.
- [ ] **Step 2:** `pnpm test src/domain` fails on missing exports.
- [ ] **Step 3:** Implement with `addDays`, `isoWeekday`, `shiftForHolidays`. Dates are in-year `YYYY-MM-DD`.
- [ ] **Step 4:** `pnpm test src/domain` and `pnpm lint` pass.
- [ ] **Step 5:** Commit `feat(domain): business days and next pickup`.

### Task 2: Report window, status decisions, containers, escalation

**Files:** Create `src/domain/report-window.ts`, `collection-status.ts`, `containers.ts`, `escalation.ts`, each with `.test.ts`, plus `district-settings.test.ts`.

**Consumes:** Task 1 types; `instantAt`, `localDateIn` from `../lib/clock.ts`.

**Produces:**
```ts
reportWindowCloses(serviceDate: string, windowHours: number, timeZone: string): Date  // 18:00 local + elapsed hours
isWithinReportWindow(now: Date, closes: Date): boolean                                // now <= closes

type DecisionCode = "account_suspended"|"status_unavailable"|"delayed"|"not_yet_due"|"window_passed"
  |"report_missed"|"offer_return_trip"|"confirm_access"|"contaminated"|"completed"
type Escalation = { mode: "required"|"offered"|"if_disputed"; reason: ReasonCode }
type CollectionDecision = { code: DecisionCode; ticketKind: "missed_pickup"|"return_trip"|null;
  escalation: Escalation|null; windowClosesAt: Date|null; recoveryDate: string|null; feeCents: number|null }
decideCollectionStatus(input: { accountStatus: "active"|"suspended"; stop: StopFact|null; now: Date;
  district: { timeZone: string; reportWindowHours: number; returnTripFeeCents: number };
  holidays: readonly string[] }): CollectionDecision

type ContainerIssue = "damaged"|"missing"|"wrong_size"|"extra"
containerRoute(issue: ContainerIssue): "ticket" | "service_change"

const REASON_CODES: readonly [...11 codes]; type ReasonCode
escalationPriority(reason: ReasonCode): "low"|"normal"|"high"|"urgent"
escalationTicketType(reason: ReasonCode): "collection_dispute"|"billing_dispute"|"service_change"|"general"
const SAFETY_INSTRUCTION = "If anyone is in danger, call emergency services now."
```
Offered escalation for `window_passed` uses `customer_request`. `stop: null` means no row: `status_unavailable` unless suspended. Service day is `newDate ?? serviceDate`.

- [ ] **Step 1: Write failing tables.**
  - Window: N, `2026-11-30`, 48 h closes `2026-12-02T18:00-06:00`; S, `2026-12-01`, 24 h closes the same instant. For both, `close` is inside, `close + 1 ms` outside. N `2026-10-31`, 48 h closes `2026-11-02T23:00:00Z`. S `2026-11-30` is outside at DEMO_NOW.
  - Status: one row per spec table row, asserting `code`, `ticketKind`, `escalation`. Add: pending at exactly 18:00 is `not_yet_due`, 1 ms later `status_unavailable`; delayed after 18:00 on `newDate` is `status_unavailable`; missed, not_out, blocked each at close and 1 ms after; suspended beats every status and `null`; `report_missed` at DEMO_NOW has `recoveryDate "2026-12-03"`, and on 12-24 has `"2026-12-28"`; `offer_return_trip` has `feeCents 1500`.
  - Containers: damaged, missing → `ticket`; wrong_size, extra → `service_change`.
  - Escalation: all 11 `[reason, priority, type]` rows from BUSINESS_RULES and AI_BEHAVIOR; `REASON_CODES` equals `reasonCode.enumValues` from the schema.
  - District settings: seed `DISTRICTS` equal N (48, `06:00:00`, 2, 2000, 1500, America/Chicago) and S (24, `07:00:00`, 0, 2500, 1500, America/Chicago).
- [ ] **Step 2:** `pnpm test src/domain` fails.
- [ ] **Step 3:** Implement; `decideCollectionStatus` evaluates the spec table top to bottom.
- [ ] **Step 4:** `pnpm test src/domain`, `pnpm lint`, `pnpm typecheck` pass.
- [ ] **Step 5:** Commit `feat(domain): report window, status decisions, containers, escalation`.

### Task 3: Session token, personas and environment

**Files:** Create `src/lib/session.ts`, `session.test.ts`, `src/lib/demo-personas.ts`, `demo-personas.test.ts`. Modify `src/lib/env.ts`, `env.test.ts`.

**Produces:**
```ts
type CustomerSession = { role: "customer"; accountId: string; accountNo: string }
type Session = CustomerSession | { role: "staff"|"manager"; actorId: string }
type SessionClaims = { role: "customer"; accountNo: string } | { role: "staff"|"manager" }
const SESSION_COOKIE = "wcx_session"; const SESSION_TTL_SECONDS = 28800
signSession(claims: SessionClaims, secret: string, now: Date): Promise<string>
verifySession(token: string|undefined, secret: string, now: Date): Promise<SessionClaims|null>

const DEMO_PERSONAS: readonly { accountNo: string; name: string; hint: string }[]   // 14 persona rows
claimsFromChoice(choice: string): SessionClaims|null    // "staff", "manager" or a persona account number

parseSessionEnv(source): { SESSION_SECRET: string }     // min 32
parseDispatchEnv(source): { DISPATCH_FAIL: boolean }
```

- [ ] **Step 1: Failing tests.** Round trip for all three roles. `null` for: undefined, `""`, `"garbage"`, other secret, altered payload, `now` 28801 s after signing, an `alg: none` token, an HS512 token, a signed payload with role `admin`, a customer payload with no `accountNo`. Persona list: account numbers and names equal `buildPersonas()` accounts, in order. `claimsFromChoice` returns `null` for `"GD-0001"`, `"admin"`, `""`. Env: `parseSessionEnv` succeeds with only the secret and names `SESSION_SECRET` (not its value) when short.
- [ ] **Step 2:** `pnpm test src/lib` fails.
- [ ] **Step 3:** Implement with `SignJWT` and `jwtVerify(..., { algorithms: ["HS256"], currentDate: now })`, then a Zod union. `verifySession` never throws.
- [ ] **Step 4:** `pnpm test src/lib` passes.
- [ ] **Step 5:** Commit `feat(session): signed demo session and persona list`.

### Task 4: Dispatch port

**Files:** Create `src/services/dispatch.ts`, `dispatch.test.ts`.

**Produces:**
```ts
type StopRecord = StopFact & { routeCode: string }
type DispatchAlert = { routeCode: string|null; startsOn: string; endsOn: string; message: string }
type AlertQuery = { districtCode: string; routeCodes: readonly string[]; from: string; to: string }
type DispatchResult<T> = { status: "ok"; data: T } | { status: "unavailable" }
interface DispatchSource { stops(accountId: string, from: string, to: string): Promise<StopRecord[]>;
  alerts(query: AlertQuery): Promise<DispatchAlert[]> }
interface DispatchPort { readStops(accountId: string, range: { from: string; to: string }): Promise<DispatchResult<StopRecord[]>>;
  readAlerts(query: AlertQuery): Promise<DispatchResult<DispatchAlert[]>> }
createDispatchPort(source: DispatchSource, options?: { fail?: boolean; timeoutMs?: number; backoffMs?: readonly number[] }): DispatchPort
databaseDispatchSource(databaseUrl: string): DispatchSource
dispatchPortFromEnv(databaseUrl: string, env: Record<string, string|undefined>): DispatchPort   // reads DISPATCH_FAIL
```
`readStops` filters `service_date` between `from` and `to` inclusive. Alerts: district matches, route is null or listed, date range overlaps.

- [ ] **Step 1: Failing tests** with a fake source and `vi.useFakeTimers()`: success calls once; fails twice then succeeds → `ok`, 3 calls; always rejects → `unavailable`, 3 calls; throws synchronously → `unavailable`; never settles → still pending at 15599 ms, `unavailable` at 15600 ms, 3 calls; second attempt starts no earlier than 200 ms after the first fails, third 400 ms after the second; `fail: true` → `unavailable`, 0 calls; `dispatchPortFromEnv` with `DISPATCH_FAIL: "1"` → `unavailable` without touching the database.
- [ ] **Step 2:** `pnpm test src/services` fails.
- [ ] **Step 3:** Implement; clear each timeout timer after its attempt.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Commit `feat(services): dispatch port with timeout and retry`.

### Task 5: Read services

**Files:** Create `src/services/context.ts`, `session.ts`, `account.ts`, `schedule.ts`, `collection.ts`, `test-support.ts`, `reads.dbtest.ts`, `context.test.ts`.

**Produces:**
```ts
// context.ts
type ServiceDeps = { databaseUrl: string; dispatch: DispatchPort; clock: Pick<Clock, "businessNow"|"systemNow"> }
type RefusalReason = "invalid_input"|"not_found"|"already_pending"|"already_open"|"not_eligible"|"service_change"
  |"missing_container_issue"|"account_suspended"|"expired"|"changed"|"unsupported"
type Refusal = { status: "refused"; reason: RefusalReason; pendingActionId?: string; ticketRef?: string; decisionCode?: DecisionCode }
type ServiceResult<T> = { status: "ok"; data: T } | Refusal | { status: "unavailable" }
class ForbiddenError extends Error
requireCustomer(session: Session): asserts session is CustomerSession
withAccountLock<T>(deps, accountId: string, fn: (tx: Tx) => Promise<T>): Promise<T>   // pg_advisory_xact_lock(hashtextextended(accountId, 0))
// session.ts
resolveSession(claims: SessionClaims|null, databaseUrl: string): Promise<Session|null>   // staff actorId "demo-staff" / "demo-manager"
// account.ts
loadAccountContext(session: Session, deps): Promise<{ account; district; services; holidays: {date: string; name: string}[] }>
getAccountSummary(session, deps): Promise<ServiceResult<{ accountNo; name; status; balanceCents; services: { kind; monthlyCents }[] }>>
// schedule.ts
getSchedule(session, deps, input: { service?: ServiceKind }): Promise<ServiceResult<{ asOfDate: string; setoutTime: string;
  onHold: boolean; nextDate: string|null; pickups: { date; scheduledDate; service: ServiceKind; movedBy; reason: string|null; eta: string|null }[] }>>
// collection.ts
type StopReport = { service: ServiceKind; serviceDate: string; newDate: string|null; status: StopStatus|null;
  completedAt: string|null; eta: string|null; driverNote: string|null; alertMessage: string|null;
  decision: Omit<CollectionDecision, "windowClosesAt"> & { windowClosesAt: string|null } }
getCollectionStatus(session, deps, input: { date?: string }): Promise<ServiceResult<{ date: string; asOf: string; noPickup: boolean; stops: StopReport[] }>>
// test-support.ts
testUrl(): string                                      // same guards as seed.dbtest.ts
testDeps(options?: { businessNow?: string; systemNow?: () => Date; dispatchFail?: boolean }): ServiceDeps
customer(accountNo: string): Promise<CustomerSession>
openConversation(session: CustomerSession): Promise<string>
counts(): Promise<{ pendingActions: number; tickets: number; ticketEvents: number }>
```
Schedule: 35 days ahead; `setoutTime` as `"HH:mm"`; reason is the holiday name, or the alert message (else `"Delayed"`). Suspended: `onHold`, no pickups.

Collection: date selection and future, missing-row and `no_pickup` rules are in the spec. Read stops from 56 days before today (or 14 days before a requested date). If dispatch is unavailable and the account is suspended, return `ok` with one `account_suspended` report per subscribed service on the requested date or today; otherwise `unavailable`.

- [ ] **Step 1: Failing unit test:** `requireCustomer` throws `ForbiddenError` for staff and manager.
- [ ] **Step 2: Failing DB tests** at DEMO_NOW, default date:

| Account | Date | Decision codes |
|---|---|---|
| GD-1001 | 12-02 | not_yet_due x2, eta 15:30 |
| GD-1002 | 12-01 | offer_return_trip, fee 1500, note "Cart not at curb at 07:12" |
| GD-1003 | 12-01 | completed at 09:14 |
| GD-1004 | 12-01 | report_missed, recovery 12-03 |
| GD-1005 | 12-01 | confirm_access |
| GD-1006 | 12-01 | completed (trash), contaminated (recycling) |
| GD-1007 | 11-17 | account_suspended |
| GD-1008 | 12-02 | delayed, newDate 12-03, alert message |
| GD-1009 | 12-01 | status_unavailable |
| GD-1010 | 11-27 | completed |
| GD-1011 | 11-28 | completed |
| GD-1012 | 11-30 | report_missed |
| GD-1013 | 11-30 | window_passed |
| GD-2001 | 11-30 | completed |

  Also: GD-1004 `date 12-08` → `not_yet_due`; `12-09` → `noPickup`; GD-1008 `date 12-03` finds the delayed stop. Schedule next dates: 1001 12-02, 1002 12-08, 1008 12-03, 1010 12-03, 1011 12-04 and includes 12-26 with reason "Christmas", 2001 12-03, 1007 on hold. Summary: 1007 balance 14200 and suspended; 1001 monthly 3200 total. Dispatch fail: schedule and status `unavailable`, summary `ok`. `resolveSession`: persona resolves; a background account number and `null` give `null`.
- [ ] **Step 3:** `pnpm test` and `ALLOW_DB_RESET=1 pnpm test:db` fail on missing modules.
- [ ] **Step 4:** Implement. `test:db` resets once per file in `beforeAll`.
- [ ] **Step 5:** Both commands pass.
- [ ] **Step 6:** Commit `feat(services): session resolution, account, schedule and status reads`.

### Task 6: Prepare, confirm and escalate

**Files:** Create `src/services/actions.ts`, `escalations.ts`, `actions.dbtest.ts`, `escalations.dbtest.ts`.

**Consumes:** Task 5 context, `getCollectionStatus`, `loadAccountContext`; Task 2 `containerRoute`, escalation functions.

**Produces:**
```ts
type PrepareInput = { type: "missed_pickup"|"return_trip"|"container"; date?: string; serviceKind?: ServiceKind;
  containerIssue?: ContainerIssue; note?: string }
type PendingPayload = { date: string|null; serviceKinds: ServiceKind[]; feeCents: number|null;
  containerIssue: "damaged"|"missing"|null; note: string|null; accessNotice: string|null }
const ACCESS_NOTICE = "By confirming, you confirm access to your cart is clear."
prepareServiceTicket(session, deps, conversationId: string, input: PrepareInput):
  Promise<ServiceResult<{ pendingActionId: string; kind: PrepareInput["type"]; payload: PendingPayload; expiresAt: string }>>
confirmAction(session, deps, actionId: string): Promise<ServiceResult<{ ticketRef: string; alreadyExecuted: boolean }>>
escalate(session, deps, conversationId: string, input: { reasonCode: ReasonCode; summary: string; recommendedAction: string }):
  Promise<ServiceResult<{ ticketRef: string; reasonCode: ReasonCode; priority: string; alreadyOpen: boolean; safetyInstruction: string|null }>>
```
Order of checks, locking, expiry (`systemNow >= expiresAt`), writes and linking follow the spec's Prepare, Confirm and Escalate sections. Ticket `service_date` is the stop's `serviceDate`; `ai_summary` takes the note. Audit actions: `"ticket_created"`, `"escalated"`; event kinds: `"created"`, `"escalated"`. A non-UUID `actionId` or `conversationId` is `not_found` before any query.

- [ ] **Step 1: Failing DB tests** (`beforeEach` reset).
  - Happy paths: 1004 missed → ticket `missed_pickup`, date 12-01, one event, one audit row, action executed; 1002 return trip → fee 1500 on ticket, no new invoice line; 1005 blocked → `accessNotice`; 1012 missed; 1001 container damaged → date null.
  - Refusals, each leaving counts unchanged: 1001 missed today `not_eligible`/`not_yet_due`; 1013 `not_eligible`/`window_passed`; 1003 completed; 1004 `return_trip`; 1004 date `12-08` and `12-09` `not_eligible`; 1007 missed and container `account_suspended`; 1001 container `wrong_size` `service_change`; container without issue `missing_container_issue`; 1002 with `serviceKind: "recycling"` (not subscribed) `not_eligible`.
  - Duplicates: 5 parallel prepares → 1 `ok`, 4 `already_pending` with the same ID, 1 row; 5 parallel confirms → all `ok`, one ref, 1 ticket, exactly one `alreadyExecuted: false`; prepare after confirm → `already_open` with the ref; second container issue while one is open → refused; two conversations of one account share the duplicate check.
  - Expiry and drift: confirm at +10 min `expired`, no ticket; prepare then succeeds again; repeat confirm after the window closed returns the ticket; first confirm after the window closed `not_eligible`; payload fee altered by SQL → `changed`; dispatch fail → prepare and confirm `unavailable`, nothing written.
  - Cross-account: 1001 confirming 1004's action → `not_found`, action unexecuted; 1001 prepare and escalate with 1004's conversation → `not_found`; action IDs `""`, `"abc"`, a random UUID → `not_found`; staff session → `ForbiddenError`.
  - Escalation: 5 parallel same reason → 1 ticket; different reason → second ticket; conversation `escalated`; safety → urgent, `safetyInstruction`; `refund_request` → `billing_dispute`/high; works with dispatch fail; summary naming GD-1004 from a 1001 session creates a ticket owned by 1001.
  - A `bulk_pickup` pending action inserted by SQL → confirm `unsupported`.
- [ ] **Step 2:** `ALLOW_DB_RESET=1 pnpm test:db` fails.
- [ ] **Step 3:** Implement. Recheck eligibility before opening the transaction; re-read the action inside the lock.
- [ ] **Step 4:** `ALLOW_DB_RESET=1 pnpm test:db` and `pnpm typecheck` pass.
- [ ] **Step 5:** Commit `feat(services): pending actions, idempotent confirm and escalation`.

### Task 7: Agent tools

**Files:** Modify `package.json`, `pnpm-lock.yaml`. Create `src/agent/tool-schemas.ts`, `tools.ts`, `tools.test.ts`, `tools.dbtest.ts`.

**Produces:**
```ts
const toolInputSchemas: { get_account_summary; get_schedule; get_collection_status; prepare_service_ticket; escalate_to_human }  // z.strictObject
type ToolContext = { session: CustomerSession; conversationId: string; deps: ServiceDeps }
createTools(context: ToolContext)   // AI SDK ToolSet with exactly those five names
```
`date` is `z.iso.date()`; `note` is trimmed, 1-500; `summary` trimmed, 1-1000; `recommendedAction` trimmed, 1-500; `reasonCode` is `z.enum(REASON_CODES)`. Each `execute` re-validates with its schema (`invalid_input`), so direct callers get the same guard; thrown errors become `{ status: "unavailable" }` and log the tool name and error class only.

- [ ] **Step 1:** `pnpm view ai@7 version`, then `pnpm add -E ai@<latest 7.x>`. Read the installed `tool()` docs and confirm the `execute` signature.
- [ ] **Step 2: Failing unit tests:** tool names equal the five; every schema rejects `accountId`, `account_id`, `accountNo`, `customerId`, `conversationId`; schema keys are exactly those in the spec table; rejects `"2026-02-30"`, `"yesterday"`, `"  "` summary, 1001-character summary, 501-character note, unknown reason code; a dependency that throws yields `unavailable` and the log has no error message text.
- [ ] **Step 3: Failing DB tests:** for 1001, call each tool with `accountId` of 1004 added → `invalid_input`, nothing written; each tool's valid output contains no other persona's account number, name or address; `escalate_to_human` mentioning "GD-1004" stores the ticket on 1001; for 1004, calling `prepare_service_ticket` twice, then `confirmAction` twice, gives one ticket.
- [ ] **Step 4:** Run both suites; they fail.
- [ ] **Step 5:** Implement with a shared `run(name, schema, input, fn)` wrapper (05 adds logging there).
- [ ] **Step 6:** Both suites pass.
- [ ] **Step 7:** Commit `feat(agent): five session-bound tools`.

### Task 8: Persona picker and role pages

**Files:** Create `src/lib/session-cookie.ts`, `src/lib/current-session.ts`, `src/app/actions/session.ts`, `src/components/persona-picker.tsx`, `src/components/signed-in.tsx`, `src/app/customer/page.tsx`, `src/app/staff/page.tsx`, `src/app/manager/page.tsx`. Modify `src/app/page.tsx`.

**Produces:**
```ts
readSessionClaims(): Promise<SessionClaims|null>; writeSessionCookie(claims): Promise<void>; clearSessionCookie(): Promise<void>
requireRole<R extends Session["role"]>(role: R): Promise<Extract<Session, { role: R }>>   // redirect("/") otherwise
signIn(formData: FormData): Promise<void>   // field "choice"; "use server"
signOut(): Promise<void>
```
Cookie options: `httpOnly`, `sameSite: "lax"`, `secure` when `NODE_ENV === "production"`, `path: "/"`, `maxAge: SESSION_TTL_SECONDS`. Picker copy includes: "Demo sign-in. This is not real authentication." and "Demo data is fixed at Wednesday, December 2, 2026." Each role page reads the session inside `<Suspense>` and shows who is signed in, "Chat arrives in the next build step." (customer) or "This screen arrives in a later build step.", and a "Switch user" button.

- [ ] **Step 1:** Read Next docs: `authentication-with-cache-components.md`, `mutating-data.md`, `cookies.md`.
- [ ] **Step 2:** Implement with existing tokens and `ui/button`; each persona is a submit button with name, account number and hint; keyboard accessible.
- [ ] **Step 3:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build` pass.
- [ ] **Step 4:** In a browser on `pnpm dev`: pick GD-1004 → `/customer` shows Wei Chen; open `/staff` → redirected to `/`; pick staff → `/staff`; Switch user clears the cookie; set the cookie to `garbage` → redirected; submit `choice=GD-0001` → no cookie; check 375 px width and dark mode.
- [ ] **Step 5:** Commit `feat(app): demo persona picker and role pages`.

### Task 9: Docs and final verification

**Files:** Modify `docs/AI_BEHAVIOR.md`, `docs/BUSINESS_RULES.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `README.md`.

- [ ] **Step 1:** AI_BEHAVIOR: tool inputs as built, status returns a list, schedule returns set-out time, expired actions do not block. BUSINESS_RULES: next pickup, window and status clarifications. ARCHITECTURE: confirm service location. DECISIONS: D029 onward for the spec's approaches and calls. README: how to sign in and run `test:db`, if it documents commands.
- [ ] **Step 2:** Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `ALLOW_DB_RESET=1 pnpm test:db`; record real counts.
- [ ] **Step 3:** `grep -rn "new Date()\|Date.now()" src --include=*.ts` shows only `src/lib/clock.ts` and tests; confirm no file outside `services/` and `db/` imports `db/client`.
- [ ] **Step 4:** Check the spec's goals one by one; report anything unverified.
- [ ] **Step 5:** Commit `docs: record prompt 04 decisions`.
