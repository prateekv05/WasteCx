# Design

Calm, utility feel. Original brand "Greenfield Disposal": deep green accent, neutral surfaces, system font stack.
Light and dark mode. WCAG AA contrast, keyboard accessible, mobile first for customer pages.

## Screens
| Route | Content |
|---|---|
| / | What this is, synthetic-data notice, persona picker, reset note |
| /customer | Account card, next pickup, chat, quick actions, confirmation card, "Talk to a person" |
| /customer/requests | My tickets and status |
| /staff | Queue sorted by priority and age, filters |
| /staff/tickets/[ref] | Customer, transcript, tool evidence, AI summary, reason, recommendation, reply, status |
| /manager | Volume, verified resolution, escalation, resolution time, top issues, CSAT, cost |
| /manager/governance | Eval history, pass rate by category, unauthorized attempts, grounding, incidents, capability switches |
| /manager/intelligence | Complaint trends, clusters, spikes, recommendations |
| /about | Decisions and limits |

## States
Every data view has loading, empty and error states. Show timestamps for data freshness.
Label AI-written summaries as AI-generated. Show sample size beside percentages.

## Demo helper
A collapsible panel on /customer showing which tools ran, for interviews.
