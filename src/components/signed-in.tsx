import { Suspense, type ReactNode } from "react";
import { signOut } from "@/app/actions/session";
import { Button } from "@/components/ui/button";

/** Frame for a role page. The session is read inside the boundary, so the shell prerenders. */
export function RolePage({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-12">
      <Suspense fallback={<p className="text-muted-foreground">Checking your demo sign-in…</p>}>
        {children}
      </Suspense>
    </main>
  );
}

export function SignedIn({ who, detail, note }: { who: string; detail: string; note: string }) {
  return (
    <>
      <header className="flex flex-col gap-2">
        <p className="text-sm font-medium text-primary">Greenfield Disposal · demo</p>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Signed in as {who}</h1>
        <p className="text-muted-foreground">{detail}</p>
      </header>
      <p>{note}</p>
      <form action={signOut}>
        <Button type="submit" variant="outline" size="lg">
          Switch user
        </Button>
      </form>
    </>
  );
}
