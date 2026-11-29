/** The only accounts the demo picker can sign in as (docs/SEED_DATA.md "Fixed personas"). */
import type { SessionClaims } from "./session.ts";

export const DEMO_PERSONAS: readonly { accountNo: string; name: string; hint: string }[] = [
  { accountNo: "GD-1001", name: "Maria Lopez", hint: "Pickup due today, truck expected 3:30 PM" },
  { accountNo: "GD-1002", name: "James Carter", hint: "Cart was not at the curb yesterday" },
  { accountNo: "GD-1003", name: "Priya Nair", hint: "Collection recorded as completed yesterday" },
  { accountNo: "GD-1004", name: "Wei Chen", hint: "Missed pickup yesterday" },
  { accountNo: "GD-1005", name: "Aisha Bello", hint: "Cart blocked by a parked car" },
  { accountNo: "GD-1006", name: "Robert Hale", hint: "Recycling marked contaminated" },
  { accountNo: "GD-1007", name: "Dana Brooks", hint: "Account suspended with a balance due" },
  { accountNo: "GD-1008", name: "Luis Ortega", hint: "Pickup delayed by ice" },
  { accountNo: "GD-1009", name: "Sam Whitfield", hint: "Collection status unknown" },
  { accountNo: "GD-1010", name: "Nora Quinn", hint: "Higher bill this month" },
  { accountNo: "GD-1011", name: "Omar Haddad", hint: "Friday pickup, shifts at Christmas" },
  { accountNo: "GD-1012", name: "Grace Kim", hint: "Missed pickup, still inside the report window" },
  { accountNo: "GD-1013", name: "Victor Ruiz", hint: "Missed pickup, report window closed" },
  { accountNo: "GD-2001", name: "Bluebird Cafe", hint: "Commercial account, two pickups a week" },
];

/** Maps a picker choice to claims. Anything outside the allow list is refused. */
export function claimsFromChoice(choice: string): SessionClaims | null {
  if (choice === "staff" || choice === "manager") return { role: choice };
  return DEMO_PERSONAS.some((p) => p.accountNo === choice)
    ? { role: "customer", accountNo: choice }
    : null;
}
