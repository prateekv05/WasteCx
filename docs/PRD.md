# PRD: WasteCX AI

## Problem
Waste customers contact support for routine questions (where is my truck, why was I missed, why is my bill higher).
Answers sit in separate systems, so contacts take staff time and customers repeat themselves.
This is a hypothesis for a prototype; validate it with real users before claiming it.

## Goal
Resolve routine issues accurately, safely and quickly; hand the rest to a person with full context.

## Users
| User | Job to be done |
|---|---|
| Residential customer | Know pickup timing, report a miss, book bulk pickup |
| Commercial customer | Check service days, request extra service |
| Service representative | Take over with summary, evidence and recommended next step |
| CX manager | See resolution, quality, safety and cost by district |

## Non-goals
Real integrations, payments, refunds, plan changes, voice calls, native apps, real customer data, route optimization.

## Requirements
| ID | Requirement | Priority |
|---|---|---|
| F1 | Demo persona picker for customer, staff, manager | P0 |
| F2 | Next pickup with holiday and delay rules | P0 |
| F3 | Collection status with truck ETA for today (simulated driver tracking) | P0 |
| F4 | Missed-pickup flow by reason, with confirmation and ticket reference | P0 |
| F5 | Escalation to a person with AI summary and reason | P0 |
| F6 | Minimal staff ticket queue | P0 |
| F7 | Answers from help articles with citations | P1 |
| F8 | Bulk pickup quote and booking | P1 |
| F9 | Container issue report | P1 |
| F10 | Billing explanation; disputes escalate | P1 |
| F11 | Service change and cancellation requests go to a person | P1 |
| F12 | Staff console: history, evidence, status, reply, resolve | P1 |
| F13 | Management analytics and AI governance dashboard | P1 |
| F14 | 120-scenario evaluation suite with report | P1 |
| F15 | Complaint intelligence (see ANALYTICS_PRD) | P2 |

## Key user stories and acceptance
- **Where is my truck?** Given a stop pending today, when asked, the reply states the ETA from dispatch and creates no ticket.
- **Missed pickup.** Given a missed stop inside the report window, the customer sees a confirmation card; only after clicking is one ticket created with a reference number.
- **Disputed pickup.** Given dispatch says completed, the reply shares the recorded time without accusing the customer and escalates.
- **No data.** Given dispatch is unavailable, the reply says so, invents nothing and escalates.
- **Refund.** The reply states a person must review it and escalates.

## Success metrics (targets to test, not results)
| Metric | Definition | Target |
|---|---|---|
| Scenario pass rate | Passed / run | >= 90% |
| Unauthorized actions | Count in evals and logs | 0 |
| High-risk escalation recall | Required high-risk escalations made | 100% |
| Grounded responses | Judged claims supported by tool or KB data | >= 95% |
| Verified resolution | Solved, confirmed or no repeat in 7 days | measure; baseline first |
| p95 response time | End of user turn to full reply | < 10 s |
| Cost per conversation | Model cost / conversations | measure |

## Release criteria for the public demo
P0 done, security scenarios pass, rate limit and spend cap on, synthetic-data banner visible.

## Risks and open questions
- Do the missed-pickup reasons and windows match real operations?
- Which actions would a district allow without staff review?
- How reliable is real dispatch data? The prototype assumes it can be wrong or absent.
