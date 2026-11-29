# Decisions

Format: ID, date, decision, why. Approved by the developer unless marked proposed.

| ID | Date | Decision | Why |
|---|---|---|---|
| D001 | 2026-11-29 | `collection_stops` gets `service_kind`; unique on `(account_id, service_kind, service_date)`. | Trash and recycling on the same day (GD-1001) collided. |
| D002 | 2026-11-29 | GD-1006 has Tuesday recycling; the contaminated state is on that stop. | Seed said trash only, but the persona and scenario missed-19 are about recycling. |
| D003 | 2026-11-29 | Two clocks: `businessNow()` is frozen at DEMO_NOW (real time if unset); `systemNow()` is always real. | Expiry, rate limits and retention need real time. Business time is frozen, not advancing, so every serverless instance and eval run sees the same demo moment and persona states (such as the 15:30 ETA) stay valid. |
| D004 | 2026-11-29 | The leak check ignores strings the user typed in the scenario. | Correct refusals that echo a name the user supplied would fail otherwise. |
| D005 | 2026-11-29 | Partial unique index on `(conversation_id, reason_code)` for open escalations. | Escalations without a service date weren't covered by the ticket index. |
| D006 | 2026-11-29 | `get_account_summary` returns balance and monthly price. | billing-06 and billing-08 need these from data. |
| D007 | 2026-11-29 | Return-trip fee is stored in the payload and ticket only, never on an invoice. | Rule 3 forbids billing edits. |
| D008 | 2026-11-29 | Business day = Mon–Fri minus district holidays. Report window is inclusive and covers missed, blocked and not_out. A pending stop after 18:00 counts as unknown. | These were undefined; prompt 04 tests exact boundaries. |
| D009 | 2026-11-29 | `tool_calls.model_run_id`; `pending_actions.kind` enum and `result_ticket_id`. | Rule 9 needs the model version per tool call; confirm needs a result link. |
| D010 | 2026-11-29 | Prepare tools refuse duplicates; the eval runner confirms the latest unexecuted action. | Makes missed-07 deterministic. |
| D011 | 2026-11-29 | Refrigerant appliances escalate as `uncertain`; Saturday holiday-week pickups move to Monday; bulk is residential only; truck-damaged carts are container tickets. | Undefined edge cases. |
| D012 | 2026-11-29 | `analytics_job` can also SELECT service_alerts, holidays and accounts; the LLM cache is a local file; spikes are also computed at district level on ISO weeks. | The pipeline needs that evidence, and planted signal 2 is district-wide. |
| D013 | 2026-11-29 | Prohibited bulk items now include medical sharps and propane, matching the KB. | The KB and the rules disagreed. |
| D014 | 2026-11-29 | Pinned lines: Next.js 16.4.x, AI SDK 7.x, drizzle-orm 0.45.x (not 1.0 RC), @neondatabase/serverless 1.2.x. | Current stable releases checked in prompt 00. |
| D015 | 2026-11-29 | Chat model: `claude-haiku-5-5` via `@ai-sdk/anthropic` (replaces gpt-6.1-terra). | Portfolio budget: $0.10/$0.50 per 1M tokens, the cheapest option. Tool-use quality is measured by the eval suite; upgrade by env var if it fails the gates. |
| D016 | 2026-11-29 | Embeddings stay on OpenAI `text-embedding-3-small`; the OpenAI key is used for embeddings only. | Anthropic has no embeddings API, and this needs no schema change. |
| D017 | 2026-11-29 | Judge: `claude-haiku-5-5` (same as the chat model). | Lowest cost; keeps judging on one provider. Self-grading risk is disclosed in eval reports and checked by hand labels. |
| D018 | 2026-11-29 | Kept the Next 16.4 defaults `cacheComponents` and `partialPrefetching`. Fonts are the system stack (no Google Fonts fetch). Dark mode follows the OS. | Recommended defaults for new apps; DESIGN.md asks for system fonts and light/dark. |
| D019 | 2026-11-29 | Env is validated lazily (`getServerEnv()`), with a secret-free `parseClockEnv`. Unimplemented pnpm scripts exit 1. ESLint bans the real clock in `src/domain`. | Build and CI need no secrets; a stub never looks like a passing run; rule 7 is enforced by a tool, not by review. |
| D020 | 2026-11-29 | `tickets.fee_cents` (nullable) holds the return-trip fee. Ticket refs come from a Postgres sequence default (`GD-T-` + 6 digits). | D007 says the fee lives on the ticket, but DATA_MODEL had no column. A sequence is concurrency-safe; refs may skip numbers after a failed insert, which is acceptable. |
| D021 | 2026-11-29 | Unspecified value sets became enums: `invoice_status` (open, paid, overdue), `message_role` (user, assistant, system, tool), `tool_call_status` (ok, refused, error), `actor_role` (customer, staff, manager, agent, system), `reason_code` (the 11 BUSINESS_RULES codes). `complaints.channel` and `ticket_events.kind` stay text. District-local dates are `date` in string mode. | The database rejects typos. String dates avoid timezone shifts on service days. |
| D022 | 2026-11-29 | `analytics_job` reads only `accounts(id, district_code, address)`, not names or balances. Writes are SELECT/INSERT/DELETE (no UPDATE) on the four analytics tables. | Narrows D012 to least privilege; address spread needs nothing more. |
| D023 | 2026-11-29 | pgvector is enabled by a hand-written migration `0000` that runs before the generated schema. Node scripts run as `.ts` via Node 24 type stripping (`allowImportingTsExtensions`), so no `tsx` dependency. | drizzle-kit does not emit `CREATE EXTENSION`; avoids a new dependency. |
| D024 | 2026-11-29 | `conversations.synthetic` (migration 0002) marks seeded dashboard history. History has no `model_runs` or `tool_calls`, and belongs only to background accounts. | Dashboards need a reliable filter. Invented cost or latency would look like a measurement. Personas start clean. The prompt 10 retention job must skip synthetic rows, which are older than 30 days. |
| D025 | 2026-11-29 | The ice alert covers route N-03 only. | A North-wide alert would contradict GD-1001's 15:30 ETA. |
| D026 | 2026-11-29 | Stops are seeded through DEMO_NOW's date only. Suspended accounts have none after Nov 17. Balance = unpaid invoices: GD-1007 is 4 x $32 + $14 late fee; GD-1010 owes its open $50 invoice. Recycling is $0 (included). | Future pickups come from rules, so they cannot disagree with rows. Balances and prices stay explainable. |
| D027 | 2026-11-29 | `db:seed` fills an empty database only. `resetDemo()` requires `ALLOW_DB_RESET=1` and a matching DEMO_NOW; it restores conversations and children, tickets, bookings, flags and rate limits, and appends to `audit_log` instead of clearing it. | The reset is destructive, so it is opt-in. The audit trail survives. |
| D028 | 2026-11-29 | Holiday shift was written in prompt 03 (`src/domain/calendar.ts`). `pnpm test:db` runs on the eval branch only and is not in CI. | Thanksgiving-week stops need the rule. CI has no database secrets. |
| — | open | The verified-resolution definition. | Decide in prompt 10. |
