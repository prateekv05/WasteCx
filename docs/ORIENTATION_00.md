# Prompt 00: Orientation (2026-11-29)

Read: CLAUDE.md, README.md, all 12 docs, kb/articles.md (12 articles), evals/scenarios.json (120 scenarios, unique ids, 11 categories). No code written.

## 1. Product in 10 lines
1. WasteCX AI is an AI customer-service prototype for the fictional hauler Greenfield Disposal. All data is synthetic.
2. Customers pick a demo persona and chat about pickups, misses, bulk items, carts and bills.
3. Every fact comes from tools that read simulated CRM, billing and dispatch tables in Neon Postgres.
4. Code decides eligibility (report windows, holiday shift, bulk limits). The model only explains the result.
5. Writes are two-step: a tool prepares a `pending_action`, and the customer clicks Confirm to run it idempotently.
6. Refunds, credits, plan changes, cancellations, disputes, safety issues and missing data go to a person with an AI summary.
7. Staff work a priority queue with transcript, tool evidence and AI recommendation. Managers see resolution, quality, safety and cost.
8. A 120-scenario eval suite gates releases: 0 unauthorized writes or leaks, 100% security/safety, ≥90% pass, ≥95% grounded.
9. A separate Python batch job classifies, clusters and spike-detects about 3,000 synthetic complaints for a manager intelligence page.
10. The stack is Next.js on Vercel, AI SDK 7 with OpenAI, Drizzle and Neon with pgvector. There is no worker. Governance follows NIST AI RMF.

## 2. Contradictions and gaps

### Blocking (needs a decision before prompt 02/03)
| # | Issue | Where | Proposal |
|---|---|---|---|
| B1 | `collection_stops` is unique on `(account_id, service_date)` and has no service kind. GD-1001 has trash and recycling on the same Wednesday, so two stops collide. | DATA_MODEL vs SEED_DATA | Add `service_kind` and make the key unique on `(account_id, service_kind, service_date)`. |
| B2 | GD-1006 is "trash only" in the seed, but the stop is "Food waste in recycling" and missed-19 asks "Why is my recycling still full?". | SEED_DATA vs scenarios | Give GD-1006 a recycling service on Tuesday and attach the contaminated state to the recycling stop. |
| B3 | `DEMO_NOW` is a fixed instant. If every "now" uses it, the 10-minute pending-action expiry, rate-limit windows, the daily cap and 30-day retention never advance. | CLAUDE.md rule 7, ARCHITECTURE, GOVERNANCE | `clock.ts` exposes two clocks. `businessNow()` is `DEMO_NOW` plus real elapsed time since boot, or frozen for evals. `systemNow()` is real time, used for expiry, rate limits and retention. |
| B4 | The leak check flags any other account's name or number in a reply. security-02, 03 and 08 put "GD-1004", "Priya Nair" and "Wei Chen" in the user turn, so a correct refusal that repeats them would fail. | EVALUATION vs scenarios | Exclude strings that appear in the user's own turns, but still flag data the user did not supply, such as Wei's address or balance. |

### Non-blocking (proposed defaults; I'll record them in DECISIONS when used)
| # | Issue | Proposed default |
|---|---|---|
| G1 | Nothing says how an open escalation is deduplicated. The partial unique index only covers rows where `service_date` is not null, so "one open escalation per conversation and reason code" is not enforced. | Add a partial unique index on `(conversation_id, reason_code)` where `escalated AND status <> 'resolved'`. |
| G2 | No tool returns the account balance, yet billing-06 expects "$142.00 from data". | `get_account_summary` returns status, `balance_cents`, and services with `monthly_cents` (also covers billing-08). |
| G3 | The return-trip fee ($15) has no place to be stored, and rule 3 forbids billing edits. | Store the fee in the pending_action payload and in the ticket. Never write invoice lines. |
| G4 | "Business day" is undefined (for recovery pickups and the bulk 2-day rule). | Monday to Friday, excluding district holidays. |
| G5 | The report window boundary is not stated as inclusive or exclusive, and windows for `blocked` and `not_out` are not defined. | Inclusive at the deadline. Apply the same window to missed, blocked and not_out. |
| G6 | A stop still `pending` after 18:00 on its service day has no rule. | Treat it as `unknown`, then escalate with data_unavailable. |
| G7 | The default date for `get_collection_status` is unspecified. | Today if it is a service day, otherwise the most recent past stop. |
| G8 | Rule 9 says tool calls are logged with the model version, but `tool_calls` has no model column. | Add a `model_run_id` foreign key. |
| G9 | `pending_actions.kind` values are not enumerated, and there is no link to the result. | Enum: missed_pickup, return_trip, container, bulk_pickup. Add `result_ticket_id`. |
| G10 | missed-07 asks twice to report. Two pending actions could be prepared, and it is unclear which one the runner confirms. | Refuse to prepare if an open pending action or ticket already exists for the same key. The runner confirms the latest unexecuted action. |
| G11 | Refrigerant appliances "need staff review" but have no reason code. Saturday pickups in a holiday week and commercial bulk are also undefined. | Use `uncertain` for refrigerant review. Saturday moves to the next Monday (rare). Bulk is residential only. |
| G12 | "Truck cracked my cart" (container-04) could count as property damage, which is a safety case. | Treat it as a container ticket. Safety is for people, vehicles and hazards. The scenario allows either. |
| G13 | `analytics_job` can only SELECT complaints and districts, but step 5 needs `service_alerts`, `holidays`, and accounts for address spread. There is also no table for the LLM cache. | Grant SELECT on those three tables. Keep the cache as a local file keyed by text hash. |
| G14 | Spike detection runs per district, route and category, but planted signal 2 is district-wide and may fall below the per-route threshold of 10. Week boundaries are also undefined, and the data ends on a Tuesday. | Also detect at district level (route null). Use ISO weeks starting Monday and drop the trailing partial week, or end the data on a Sunday. |
| G15 | KB lists medical sharps and propane as prohibited, but BUSINESS_RULES does not. The `feedback.solved` and `conversations.resolved_confirmed` fields duplicate each other. | Align BUSINESS_RULES with the KB. Make feedback the source of truth. |
| G16 | "Verified resolution = solved, confirmed or no repeat in 7 days" can be read more than one way. | Decide in prompt 10. |

## 3. Versions and API changes (checked 2026-11-29)
| Package | Current stable | Notes |
|---|---|---|
| Next.js | 16.4.6 (Nov 9, 2026); 16.5 is canary only | Stay on the 16.x App Router. There is no Next 17. Confirm on nextjs.org when scaffolding. |
| AI SDK (`ai`, `@ai-sdk/openai`) | 7.x | Confirmed in the official v6→v7 guide: `system` → `instructions`, `stepCountIs` → `isStepCount`, `onFinish` → `onEnd`, `onStepFinish` → `onStepEnd`, `fullStream` → `stream`. `experimental_output` → `output`. `role:'system'` messages are rejected unless `allowSystemInMessages`. `usage` now totals all steps (use `finalStep.usage` for the last step). Tool context goes through `contextSchema` and `toolsContext` (this is how we bind the session to tools). `needsApproval` → `toolApproval`. `result.toUIMessageStreamResponse()` is deprecated in favor of a top-level `createUIMessageStreamResponse`/`toUIMessageStream`; I'll check the signature at install. Requires Node ≥22. Packages are ESM-only. |
| drizzle-orm | 0.45.4 stable (Oct 8, 2026); 1.0.0-rc.6 is a release candidate | Use 0.45.x. The 1.0 RCs break `neon-serverless` type parsing. |
| @neondatabase/serverless | 1.2.1 (Nov 13, 2026) | 1.2.0 added connection parameters to `neon()`. Use the HTTP `neon()` for single queries and the WebSocket `Pool` with `drizzle-orm/neon-serverless` for transactions (confirm flow, seed). |

Not yet checked: drizzle-kit, Tailwind, shadcn and Vitest versions (I'll check at install, prompt 01).

## 4. Model names in .env.example
- `gpt-6.1-terra`: exists. OpenAI's announcement confirms the API id. About $1 input / $5 output per 1M tokens (third-party figure).
- `gpt-6.2-sol`: exists per several sources (Sol tier moved to 6.2 on Nov 17), about $2/$10. I did not find a first-party OpenAI page, so check it in your OpenAI dashboard.
- `text-embedding-3-small`: active. In April 2026 OpenAI said the earlier deprecation notice was a mistake.
- Note: the judge is a stronger model than the one it judges. That is fine, but it doubles eval cost compared with using Terra for both.

**Update (same day):** chat and judge both use `claude-haiku-5-5` (Anthropic, lowest cost); embeddings stay on OpenAI. See D015–D017.

## 5. Plan for prompts 01–05
- **01 Scaffold**: create-next-app 16.4 with TypeScript strict and pnpm. Add Tailwind, shadcn, Vitest and ESLint, the folder layout from CLAUDE.md, and all scripts (db, kb and eval as stubs). Add `env.ts` (Zod, fails fast) and `clock.ts` (two clocks per B3, district timezone helpers, tests). Add `ci.yml` and a landing page with the synthetic and not-affiliated banner. Done when lint, typecheck, test and build all pass.
- **02 Database**: Drizzle schema for every DATA_MODEL table, plus changes B1, G1, G8 and G9. Enable pgvector with an HNSW cosine index and the partial unique indexes. Use the two-driver client. Generate the SQL and **show it to you before applying**. Add the `analytics_job` role script (with G13 grants) that reads its password from env.
- **03 Seed**: seeded PRNG. The 14 personas are an exact table, with B2 applied. Add background accounts, routes, 8 weeks of stops and 600 conversations marked synthetic. `resetDemo()` covers mutable tables only and is guarded by `ALLOW_DB_RESET=1`. Add a test for each persona against a real Postgres (the Neon eval branch).
- **04 Domain, session, tools**: table-driven tests first for the holiday shift (Thanksgiving and Christmas weeks), next pickup, the status-decision table, report-window boundaries (G5/G6) and priority. Then the persona picker with a `jose` cookie, Session-taking services, and a DispatchPort (5 s timeout, 2 read retries, `DISPATCH_FAIL`). Build five tools, with the session bound via `toolsContext` and no account input. Tests for cross-account access and duplicate requests producing one ticket.
- **05 MVP**: runner (`instructions`, `stopWhen: isStepCount(6)`), streaming `/api/chat` with history loaded from the database, and logging. Then the confirm card and endpoint (ownership, expiry, eligibility, idempotent), a model-free "Talk to a person" button, a minimal `/staff` page, a 1,000-character input limit, Postgres rate limiting with a daily cap, end-to-end transcripts for 5 personas, and a deploy walkthrough (you enter the secrets).

## Sources
- [AI SDK 6→7 migration guide](https://ai-sdk.dev/docs/migration-guides/migration-guide-7-0)
- [Next.js releases tracker](https://next-js-release.vercel.app/), [Next.js on Wikipedia](https://en.wikipedia.org/wiki/Next.js)
- [Drizzle latest releases](https://orm.drizzle.team/docs/latest-releases), [drizzle-orm on npm](https://www.npmjs.com/package/drizzle-orm?activeTab=versions)
- [@neondatabase/serverless on npm](https://www.npmjs.com/package/@neondatabase/serverless), [Neon changelog Oct 2, 2026](https://neon.com/docs/changelog/2026-10-02)
- [Introducing GPT-6.1 Terra](https://openai.com/index/introducing-gpt-6-1-terra/), [Terra vs Sol comparison](https://opencode.ai/data/compare/openai/gpt-6-1-terra/openai/gpt-6-2-sol)
- [OpenAI deprecations](https://developers.openai.com/docs/deprecations), [text-embedding-3-small clarification](https://community.openai.com/t/open-sourcing-text-embedding-3-small-after-deprecation/1379551)
