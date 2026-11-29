import { redirect } from "next/navigation";
import { resolveSession } from "../services/session.ts";
import { parseDatabaseEnv } from "./env.ts";
import { readSessionClaims } from "./session-cookie.ts";
import type { Session } from "./session.ts";

/** The signed-in session, if it has this role. Anyone else goes back to the picker. */
export async function requireRole<R extends Session["role"]>(
  role: R,
): Promise<Session & { role: R }> {
  const claims = await readSessionClaims();
  if (claims?.role !== role) redirect("/");
  const session = await resolveSession(claims, parseDatabaseEnv(process.env).DATABASE_URL);
  if (!session) redirect("/");
  return session as Session & { role: R };
}
