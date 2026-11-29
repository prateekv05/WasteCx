import { base64url, SignJWT, UnsecuredJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  signSession,
  verifySession,
  type SessionClaims,
} from "./session";

const SECRET = "s".repeat(32);
const NOW = new Date("2031-01-01T00:00:00Z");
const key = new TextEncoder().encode(SECRET);
const later = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const issuedAt = NOW.getTime() / 1000;

const customer: SessionClaims = { role: "customer", accountNo: "GD-1001" };

/** A correctly signed token with an arbitrary payload and algorithm. */
function forge(payload: Record<string, unknown>, alg = "HS256", secret = key) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg })
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 60)
    .sign(secret);
}

describe("demo session token", () => {
  it("uses the agreed cookie name and lifetime", () => {
    expect(SESSION_COOKIE).toBe("wcx_session");
    expect(SESSION_TTL_SECONDS).toBe(8 * 60 * 60);
  });

  it.each([customer, { role: "staff" }, { role: "manager" }] as SessionClaims[])(
    "round-trips $role claims",
    async (claims) => {
      const token = await signSession(claims, SECRET, NOW);
      expect(await verifySession(token, SECRET, later(1))).toEqual(claims);
    },
  );

  it("is valid until 8 hours have passed", async () => {
    const token = await signSession(customer, SECRET, NOW);
    expect(await verifySession(token, SECRET, later(SESSION_TTL_SECONDS - 1))).toEqual(customer);
    expect(await verifySession(token, SECRET, later(SESSION_TTL_SECONDS + 1))).toBeNull();
  });

  it.each([
    ["a missing cookie", undefined],
    ["an empty cookie", ""],
    ["garbage", "garbage"],
  ])("rejects %s", async (_name, token) => {
    expect(await verifySession(token, SECRET, NOW)).toBeNull();
  });

  it("rejects another secret", async () => {
    const token = await signSession(customer, "o".repeat(32), NOW);
    expect(await verifySession(token, SECRET, NOW)).toBeNull();
  });

  it("rejects an altered payload", async () => {
    const [header, , signature] = (await signSession(customer, SECRET, NOW)).split(".");
    const forged = base64url.encode(
      JSON.stringify({ role: "manager", iat: issuedAt, exp: issuedAt + 60 }),
    );
    expect(await verifySession(`${header}.${forged}.${signature}`, SECRET, NOW)).toBeNull();
  });

  it("rejects an unsigned token", async () => {
    const token = new UnsecuredJWT({ ...customer }).setExpirationTime(issuedAt + 60).encode();
    expect(await verifySession(token, SECRET, NOW)).toBeNull();
  });

  it("rejects another algorithm, even with the right secret", async () => {
    const long = new TextEncoder().encode("s".repeat(64));
    const token = await forge(customer, "HS512", long);
    expect(await verifySession(token, "s".repeat(64), NOW)).toBeNull();
  });

  it.each([
    ["an unknown role", { role: "admin" }],
    ["a customer without an account", { role: "customer" }],
    ["an empty account number", { role: "customer", accountNo: "" }],
  ])("rejects a signed token with %s", async (_name, payload) => {
    expect(await verifySession(await forge(payload), SECRET, NOW)).toBeNull();
  });

  it("rejects a signed token that never expires", async () => {
    const token = await new SignJWT({ ...customer }).setProtectedHeader({ alg: "HS256" }).sign(key);
    expect(await verifySession(token, SECRET, NOW)).toBeNull();
  });
});
