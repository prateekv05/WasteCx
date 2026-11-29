/** The demo session cookie. Server-only: uses Next.js request APIs and the signing secret. */
import { cookies } from "next/headers";
import { connection } from "next/server";
import { systemNow } from "./clock.ts";
import { parseSessionEnv } from "./env.ts";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  signSession,
  verifySession,
  type SessionClaims,
} from "./session.ts";

const secret = () => parseSessionEnv(process.env).SESSION_SECRET;

export async function readSessionClaims(): Promise<SessionClaims | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // Expiry is judged against the real clock at request time. Next.js can prerender with the
  // cookie already available, where reading the clock is an error, so wait for the request.
  await connection();
  return verifySession(token, secret(), systemNow());
}

/** Only callable from a Server Action or Route Handler. */
export async function writeSessionCookie(claims: SessionClaims): Promise<void> {
  const token = await signSession(claims, secret(), systemNow());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
