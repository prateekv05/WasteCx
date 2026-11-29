import { describe, expect, it } from "vitest";
import { buildPersonas } from "../db/seed/personas";
import { claimsFromChoice, DEMO_PERSONAS } from "./demo-personas";

describe("demo personas", () => {
  it("lists exactly the seeded personas, in order", () => {
    expect(DEMO_PERSONAS.map(({ accountNo, name }) => ({ accountNo, name }))).toEqual(
      buildPersonas().map(({ account }) => ({ accountNo: account.accountNo, name: account.name })),
    );
    expect(DEMO_PERSONAS).toHaveLength(14);
  });

  it("gives every persona a hint", () => {
    expect(DEMO_PERSONAS.filter((p) => p.hint.trim() === "")).toEqual([]);
  });

  it.each([
    ["GD-1004", { role: "customer", accountNo: "GD-1004" }],
    ["staff", { role: "staff" }],
    ["manager", { role: "manager" }],
  ])("turns the choice %s into claims", (choice, claims) => {
    expect(claimsFromChoice(choice)).toEqual(claims);
  });

  it.each(["GD-0001", "admin", "customer", "", "gd-1004", " GD-1004"])(
    "refuses the choice %j",
    (choice) => {
      expect(claimsFromChoice(choice)).toBeNull();
    },
  );
});
