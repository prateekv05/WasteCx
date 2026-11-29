# WasteCX AI build kit

An independent portfolio prototype: AI customer service for a fictional waste hauler, plus complaint analytics.
All customers, accounts, routes and complaints are synthetic.

## Assumptions (change before prompt 00 if needed)
| Choice | Value |
|---|---|
| Build tool | Claude Code |
| Model provider | Anthropic (chat, judge); OpenAI (embeddings only) |
| Demo access | One-click demo personas, no real login |
| App | Next.js + TypeScript on Vercel, Neon Postgres + pgvector |
| Python | Offline analytics only (`analytics/`) |
| Fictional company | Greenfield Disposal (never use a real company's name or branding) |

## Before you start
1. Install Node.js 22+, git, Python 3.12+, `uv`, Claude Code.
2. Create accounts: GitHub, Neon, Vercel, Anthropic API, OpenAI API (embeddings only).
3. Set a monthly spending limit in both the Anthropic and OpenAI accounts.
4. Create a Neon project with two branches: `main` and `eval`.
5. Unzip this kit into an empty folder, then run `git init`.
6. Copy `.env.example` to `.env.local` and fill it in yourself. Never paste keys into a chat.

## How to build
Open Claude Code in the folder. Paste one prompt at a time from `prompts/BUILD_PROMPTS.md`.
After each: run the checks, try it yourself, commit, then start a fresh session (`/clear`).

| Milestone | Prompts | Result |
|---|---|---|
| Apply-ready demo | 00-05 | Pickup status and missed pickup with human handoff, deployed |
| Full CX platform | 06-10 | All request types, staff console, guardrails, evals, dashboards |
| Analytics project | 11-12 | Complaint intelligence |
| Ship and present | 13-14 | Hardened app, case study, video |

## Map
- `CLAUDE.md`: standing rules for Claude Code
- `docs/`: PRD, architecture, data model, business rules, AI behavior, journeys, design, evaluation, governance, seed data, analytics PRD, deployment
- `prompts/`: build prompts
- `evals/scenarios.json`: 120 test scenarios
- `kb/articles.md`: fictional help articles for retrieval
- `deliverables/`: case study, rollout plan, ROI model, video script, resume bullets

## What you must do yourself
Check every business rule against your own waste operations experience. Write the final case study in your own words.
Report only results you measured.
