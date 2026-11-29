# Business rules (design assumptions: verify against real operations)

## District settings
| Setting | North (N) | South (S) |
|---|---|---|
| Missed-pickup report window after 18:00 on service day | 48 h | 24 h |
| Set-out time | 06:00 | 07:00 |
| Free bulk items per calendar year | 2 | 0 |
| Fee per bulk item beyond free | $20 | $25 |
| Return-trip fee | $15 | $15 |
| Timezone | America/Chicago | America/Chicago |

## Definitions
- Business day: Monday to Friday, excluding district holidays.
- Service day: the stop's `new_date` if set, otherwise its `service_date`.
- Report window: closes at 18:00 on the service day plus the district hours, inclusive. The hours are elapsed
  hours, so a daylight-saving weekend moves the closing wall time by one hour. It applies to missed, blocked
  and not_out stops.
- A stop still `pending` or `delayed` after 18:00 on its service day is treated as `unknown`. Exactly 18:00 is
  still "not yet due".

## Holiday shift
If a district holiday falls Monday to Friday, every pickup on that weekday or later that week moves one day later
(Friday moves to Saturday; a Saturday pickup that week moves to the next Monday). Weekend holidays change nothing.

## Next pickup
Earliest scheduled date on or after today, after holiday shift and any stop-level `new_date`.
Today counts until the stop is completed, so a missed or not-out stop today still shows today.
A shifted Saturday that lands on a Monday pickup is listed once. Suspended accounts have no next pickup.

## Collection status decisions
| Stop state | Reply | Action |
|---|---|---|
| pending, today before 18:00 | Not yet due; give ETA if present | none |
| delayed | Give new date and alert message | none |
| missed, inside window | Apologize, offer recovery pickup next business day | pending_action missed_pickup |
| not_out | Share driver note, offer paid return trip | pending_action return_trip (show fee) |
| blocked | Ask customer to confirm access is clear, then offer return | pending_action missed_pickup |
| contaminated | Explain rule and how to fix; if disputed, escalate | none or escalate collection_dispute |
| completed, customer disputes | Share recorded time neutrally | escalate collection_dispute |
| any, account suspended | Say service is on hold; do not debate balance | escalate account_suspended |
| unknown or system unavailable | Say status cannot be confirmed | escalate data_unavailable |
| missed, outside window | Say the window has passed | offer escalation |

The first matching row applies: suspended account, then unavailable or unknown, then the stop's state.
A future pickup day with no stop record is "not yet due". Today or a past pickup day with no record is unknown.

## Tickets
- A ticket is first prepared, and created only when the customer confirms. A prepared request expires after
  10 minutes, and eligibility and fee are checked again at confirmation.
- If the date, fee or covered services changed, or access now has to be confirmed, nothing is created and the
  request expires so the customer can ask again.
- The ticket records what was confirmed: services or container problem, access confirmation and note.
- One ticket per account, type and service day, even when two services qualify on that day.
- A ticket of the same type already open at confirmation is returned; no second one is created.
- Suspended accounts cannot prepare any ticket, including container tickets.

## Bulk pickup
Residential accounts only. Allowed: furniture, mattress, appliance without refrigerant. Not allowed: paint, chemicals,
batteries, tires, medical sharps, propane tanks. Refrigerant appliances need staff review (escalate `uncertain`). Max 5 items. Earliest date: next regular pickup at least 2 business
days away. Show fee before confirmation.

## Containers
Types: damaged, missing, wrong size, extra. Damaged or missing creates a pending ticket. Size or extra cart is a service change.
One container request or ticket can be open per account. A cart damaged by a truck is a container ticket, not safety
(safety covers people, vehicles, spills, fire and threats).

## Billing
May read the last two invoices and explain line differences. Never promises credits. Disputes and refunds escalate.

## Escalation reason codes and priority
| Code | Priority |
|---|---|
| safety (injury, spill, fire, property damage, threat) | urgent |
| security (attempt to access another account or misuse) | high |
| account_suspended, billing_dispute, refund_request, cancellation | high |
| collection_dispute, data_unavailable, customer_request | normal |
| service_change, uncertain | normal |

Safety: tell the customer to call emergency services if anyone is in danger.
A customer asking for a person always gets one.
