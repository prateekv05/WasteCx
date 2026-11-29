"use server";

import { redirect } from "next/navigation";
import { claimsFromChoice } from "@/lib/demo-personas";
import { clearSessionCookie, writeSessionCookie } from "@/lib/session-cookie";

/** Anyone can post to a Server Action, so the choice is checked against the allow list. */
export async function signIn(formData: FormData): Promise<void> {
  const claims = claimsFromChoice(String(formData.get("choice") ?? ""));
  if (!claims) redirect("/");
  await writeSessionCookie(claims);
  redirect(`/${claims.role}`);
}

export async function signOut(): Promise<void> {
  await clearSessionCookie();
  redirect("/");
}
