# Seed data

Deterministic (fixed random seed). `DEMO_NOW=2026-12-02T14:00:00-06:00` (a Wednesday).
Holidays: 2026-11-26 Thanksgiving, 2026-12-25 Christmas, both districts.

## Fixed personas (tests depend on these)
| Account | Name | District | Pickup | State at DEMO_NOW |
|---|---|---|---|---|
| GD-1001 | Maria Lopez | N | Wed | Dec 2 pending, ETA 15:30 |
| GD-1002 | James Carter | N | Tue | Dec 1 not_out, note "Cart not at curb at 07:12" |
| GD-1003 | Priya Nair | N | Tue | Dec 1 completed 09:14 |
| GD-1004 | Wei Chen | S | Tue | Dec 1 missed |
| GD-1005 | Aisha Bello | N | Tue | Dec 1 blocked, note "Parked car blocking cart" |
| GD-1006 | Robert Hale | S | Tue | Dec 1 contaminated, note "Food waste in recycling" |
| GD-1007 | Dana Brooks | S | Tue | suspended, balance $142.00 |
| GD-1008 | Luis Ortega | N | Wed | Dec 2 delayed to Dec 3, ice alert |
| GD-1009 | Sam Whitfield | S | Tue | Dec 1 unknown |
| GD-1010 | Nora Quinn | N | Thu | November invoice $18 higher: one extra pickup line |
| GD-1011 | Omar Haddad | S | Fri | Next Dec 4; Christmas week moves to Sat Dec 26 |
| GD-1012 | Grace Kim | N | Mon | Nov 30 missed (inside 48 h: deadline Dec 2 18:00) |
| GD-1013 | Victor Ruiz | S | Mon | Nov 30 missed (outside 24 h) |
| GD-2001 | Bluebird Cafe | N | Mon, Thu | commercial, normal |

Trash only unless noted; Maria also has recycling on Wednesday; Robert Hale also has recycling on Tuesday
(his Dec 1 contaminated state is on the recycling stop; his trash stop that day is completed).
Standard monthly price $32 residential, $180 commercial. Nora: October $32.00, November $50.00.
Bulk items used this year: all zero.

## Background data
About 300 more accounts, 12 routes, 8 weeks of stops, 600 historical conversations with tickets and feedback
for dashboards. Mark dashboard history as synthetic.

## Complaints (analytics)
About 3,000 over 13 weeks ending Dec 1. Categories: missed_pickup, billing, schedule, container, other.
Planted signals, stored in `analytics/ground_truth.json` (never read by the pipeline):
1. Route S-04 missed pickups on Tuesdays roughly triple in the last 2 weeks.
2. District N schedule questions jump in Thanksgiving week (communication issue).
Include typos, duplicates and mixed complaints. Vary wording.
