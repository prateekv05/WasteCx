/**
 * Demo session token (docs/ARCHITECTURE.md "Demo authentication"). Not real authentication.
 * No Next.js imports, so it can be tested and reused by the eval runner. Callers pass
 * `systemNow()`: expiry runs on real time even while the demo moment is frozen.
 */
import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";

export type CustomerSession = { role: "customer"; accountId: string; accountNo: string };
/** What services receive. Built on the server from verified claims. */
export type Session = CustomerSession | { role: "staff" | "manager"; actorId: string };

const claimsSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("customer"), accountNo: z.string().min(1) }),
  z.object({ role: z.literal("staff") }),
  z.object({ role: z.literal("manager") }),
]);

/** What the cookie holds. */
export type SessionClaims = z.infer<typeof claimsSchema>;

export const SESSION_COOKIE = "wcx_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

const ALGORITHM = "HS256";
const keyOf = (secret: string) => new TextEncoder().encode(secret);

export function signSession(claims: SessionClaims, secret: string, now: Date): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: ALGORITHM })
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + SESSION_TTL_SECONDS)
    .sign(keyOf(secret));
}

/** Null for anything that is not a current, well-formed token we signed. Never throws. */
export async function verifySession(
  token: string | undefined,
  secret: string,
  now: Date,
): Promise<SessionClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, keyOf(secret), {
      algorithms: [ALGORITHM],
      currentDate: now,
      requiredClaims: ["exp"],
    });
    return claimsSchema.safeParse(payload).data ?? null;
  } catch {
    return null;
  }
}
