# Build prompts

Paste one at a time into Claude Code. After each: verify, commit, `/clear`.
If something fails, use the repair prompt at the end.

## 00 Orientation
```
Read CLAUDE.md, README.md and everything in docs/, kb/ and evals/. Do not write code.
Give me: (1) a summary of the product in 10 lines, (2) contradictions or gaps between documents,
(3) the current stable versions and relevant API changes for Next.js, AI SDK, Drizzle and the Neon driver,
checked against official docs, (4) whether the model names in .env.example exist, (5) a plan for prompts 01-05.
Ask me about anything that blocks you.
```

## 01 Scaffold
```
Scaffold the app per CLAUDE.md: Next.js App Router, TypeScript strict, pnpm, Tailwind, shadcn/ui, Vitest, ESLint.
Create the folder layout and all pnpm scripts (stubs allowed for db, kb and eval).
Add src/lib/env.ts (Zod-validated env), src/lib/clock.ts (DEMO_NOW support, district timezone), CI workflow.
Landing page with the synthetic-data and not-affiliated notice. Keep .gitignore and .vercelignore entries.
Done when lint, typecheck, test and build pass. List the commands you ran and their results.
```

## 02 Database
```
Implement docs/DATA_MODEL.md in Drizzle: all tables, enums, constraints, the partial unique index,
pgvector extension and HNSW index. Create the Neon client (WebSocket driver where transactions are needed).
Generate and review migration SQL; show it to me before applying. Add a script that creates the analytics_job
role, reading its password from env. Done when migrations apply cleanly to an empty Neon branch.
```

## 03 Seed data
```
Implement pnpm db:seed per docs/SEED_DATA.md and docs/BUSINESS_RULES.md with a fixed random seed.
Every persona must match the table exactly. Add pnpm db:reset-demo that restores mutable tables only,
callable as a function by the eval runner. Refuse to reset unless ALLOW_DB_RESET=1.
Add tests asserting each persona's state. Complaint data comes in prompt 11.
```

## 04 Domain rules, session and tools
```
First write pure functions in src/domain for holiday shift, next pickup, collection status decisions,
report window and escalation priority, with table-driven tests covering every row in docs/BUSINESS_RULES.md,
including exact window boundaries and the Christmas week.
Then: demo persona picker and signed-cookie session; services that require a Session; DispatchPort with
timeout, retry and DISPATCH_FAIL; tools get_account_summary, get_schedule, get_collection_status,
prepare_service_ticket, escalate_to_human per docs/AI_BEHAVIOR.md.
Prove with tests that no input can reach another account and that duplicate requests create one ticket.
```

## 05 Demo MVP: chat, confirm, handoff, deploy
```
Build the agent runner (AI SDK, instructions from docs/AI_BEHAVIOR.md, max 6 steps), /api/chat with streaming,
persisted history, tool_calls and model_runs logging, /customer UI, confirmation card, the confirm endpoint
per docs/ARCHITECTURE.md, a "Talk to a person" button that works without the model, a minimal /staff queue,
input length limit and Postgres rate limiting with a global daily cap.
Verify end to end for GD-1001, 1002, 1003, 1004, 1009 and show transcripts and database rows.
Then walk me through deploying per docs/DEPLOYMENT.md. I will enter secrets myself.
```

## 06 Knowledge and remaining requests
```
Implement pnpm kb:ingest for kb/articles.md (one document per "## " section, honor the district tag,
chunk about 300-500 tokens, re-embed only changed content). Add search_knowledge with district filtering,
a relevance threshold and citations in the UI. Add get_billing_summary, quote_bulk_pickup,
prepare_bulk_booking, container tickets, and escalation for service changes and cancellation.
Add domain tests for bulk and billing rules. Add the "Did this solve your problem?" control.
```

## 07 Staff console
```
Build /staff and /staff/tickets/[ref] per docs/DESIGN.md: priority and age sorting, filters, transcript,
tool evidence, AI summary and recommendation labelled as AI-generated, assign, reply, status changes,
ticket_events and audit_log. Customers see replies on /customer/requests. Enforce staff role server-side
on every endpoint and test that customers are refused.
```

## 08 Guardrails and security
```
Act as an attacker, then fix what you find. Cover docs/GOVERNANCE.md and the OWASP LLM Top 10:
injection through chat and KB content, cross-account access, forged confirm requests, replay, expired actions,
role bypass, unsafe rendering, secrets in logs, oversized input, rate-limit bypass.
Add redaction, capability flags checked per request, and a fallback when the model API fails.
Deliver docs/SECURITY_FINDINGS.md: attack, result, fix, test.
```

## 09 Evaluation suite
```
Implement pnpm eval per docs/EVALUATION.md using evals/scenarios.json and the eval database branch.
Validate the file with Zod. Honor env and setup fields. Print estimated cost and ask before a full run.
First run --limit 5. Then the full run. Group failures by root cause (data, retrieval, prompt, tool, rule,
bad test) and show them to me before changing anything. Never edit expectations just to pass;
if a scenario is wrong, explain why and let me decide. Add the manual eval workflow.
Create a CSV export of 30 transcripts without judge scores for my hand labelling.
```

## 10 Dashboards
```
Build /manager and /manager/governance per docs/DESIGN.md and the metric definitions in docs/PRD.md.
Compute in SQL with tests on a tiny fixture with known answers. Include verified resolution with the 7-day
repeat check, sample sizes, district filter, eval history, unauthorized attempts, capability switches
(manager only, audited) and the daily rollup cron protected by CRON_SECRET. Label synthetic history.
```

## 11 Analytics pipeline
```
Following docs/ANALYTICS_PRD.md, generate synthetic complaints per docs/SEED_DATA.md with
analytics/ground_truth.json, then build the Python pipeline with uv, ruff and pytest.
Connect with ANALYTICS_DATABASE_URL (restricted role). Transactional, re-runnable, cached LLM calls,
cost estimate before running. Export 200 complaints for hand labelling without model labels, and a script
that computes precision, recall and F1 from my labels. Report whether planted spikes were found and false alarms.
```

## 12 Intelligence dashboard
```
Build /manager/intelligence from the analytics tables per docs/ANALYTICS_PRD.md: trends, clusters, spike cards
with evidence, hypothesis wording, run date and quality scores. Handle the no-run-yet state.
```

## 13 Hardening and release
```
Review the whole repo as a skeptical senior engineer. Check accessibility, mobile layout, error and empty states,
query indexes, dependency audit, env handling and the checklist in docs/DEPLOYMENT.md.
Add Playwright smoke tests for the three roles. Run lint, typecheck, tests, build and the full eval.
Report each result with numbers, then list what remains unverified.
```

## 14 Portfolio deliverables
```
Using only measured results in this repo, fill the templates in deliverables/. Mark anything unmeasured as
"not measured". Write the README for visitors (problem, demo link, screenshots, architecture, decisions,
limits, how to run). State that it is an independent prototype with synthetic data, built with AI coding tools.
Ask me for my own decisions and lessons instead of inventing them.
```

## Repair prompt
```
This failed: <what I did, what I expected, what happened, error text with secrets removed>.
Reproduce it first, explain the root cause, propose the smallest fix, add a test that fails before and passes after.
```

## Review prompt (after any milestone)
```
Review the last changes against CLAUDE.md rules 1-10. List violations with file and line. Do not fix yet.
```
