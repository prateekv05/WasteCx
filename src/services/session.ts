import { eq } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { accounts } from "../db/schema.ts";
import { claimsFromChoice } from "../lib/demo-personas.ts";
import type { Session, SessionClaims } from "../lib/session.ts";

/**
 * Turns verified cookie claims into a Session. The one lookup that runs without a session,
 * so it only ever resolves allow-listed personas. Anything else counts as signed out.
 */
export async function resolveSession(
  claims: SessionClaims | null,
  databaseUrl: string,
): Promise<Session | null> {
  if (!claims) return null;
  if (claims.role !== "customer") return { role: claims.role, actorId: `demo-${claims.role}` };
  if (!claimsFromChoice(claims.accountNo)) return null;

  const [account] = await getDb(databaseUrl)
    .select({ id: accounts.id })
    .from(accounts)
    .where(eq(accounts.accountNo, claims.accountNo));
  return account ? { role: "customer", accountId: account.id, accountNo: claims.accountNo } : null;
}
