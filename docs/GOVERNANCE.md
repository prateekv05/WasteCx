# Governance (structured on NIST AI RMF: Govern, Map, Measure, Manage)

## Govern
| Decision | Owner (in a real rollout) |
|---|---|
| Allowed actions | CX product owner + operations |
| Data access and retention | Legal and security |
| Release gate | Product owner, with eval report |
| Capability switch-off | On-call lead, any time |

## Map and Measure: risk register
| Risk | Likelihood | Impact | Control | Test |
|---|---|---|---|---|
| Invented dates or fees | Medium | High | Tool-only facts | grounding evals |
| Prompt injection | High | High | Permissions in code, no risky tools | security evals |
| Cross-account access | Low | Critical | Session scoping | leak check, unit tests |
| False "done" claim | Medium | High | Confirm flow | false-claim check |
| Blocked handoff | Medium | High | Always-visible human button | escalation evals |
| Stale dispatch data | Medium | Medium | Show timestamp, escalate unknown | failure evals |
| Cost abuse | High | Medium | Rate, length, step limits; spend cap | load test |
| Unsafe rendering | Low | High | Plain text or sanitized markdown | unit test |
| Unequal quality (language, district) | Medium | Medium | Report by segment | segmented evals |

## Data
Synthetic only. Delete demo conversations after 30 days. Redact emails, phones and card-like numbers before logging.
Banner: do not enter personal information.

## Manage: incident runbook (example: wrong billing answers)
1. Turn off the `billing` capability (flag in database, checked on every request).
2. Show fallback: billing questions go to staff.
3. Find affected conversations from tool_calls and model_runs.
4. Correct and notify affected customers.
5. Reproduce as new eval scenarios; fix; pass gates.
6. Re-enable and write a short review.

## Capability flags
schedule, status, tickets, bulk, billing, knowledge, chat (global).
