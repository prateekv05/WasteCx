import { signIn } from "@/app/actions/session";
import { Button } from "@/components/ui/button";
import { DEMO_PERSONAS } from "@/lib/demo-personas";

const staffRoles = [
  {
    choice: "staff",
    name: "Service rep",
    body: "Work the escalation queue with transcript, tool evidence and AI summary.",
  },
  {
    choice: "manager",
    name: "CX manager",
    body: "See resolution, quality, safety and cost by district.",
  },
];

function Choice({ choice, title, detail }: { choice: string; title: string; detail: string }) {
  return (
    <Button
      type="submit"
      name="choice"
      value={choice}
      variant="outline"
      className="h-auto w-full flex-col items-start gap-1 p-3 text-left whitespace-normal"
    >
      <span className="font-medium">{title}</span>
      <span className="font-normal text-muted-foreground">{detail}</span>
    </Button>
  );
}

/** One form; the button pressed says who to sign in as. */
export function PersonaPicker() {
  return (
    <section aria-labelledby="sign-in" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="sign-in" className="text-xl font-semibold">
          Choose who to be
        </h2>
        <p className="text-sm text-muted-foreground">
          Demo sign-in. This is not real authentication. Demo data is fixed at Wednesday, December
          2, 2026.
        </p>
      </div>
      <form action={signIn} className="flex flex-col gap-6">
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 font-medium">
            Customer: ask about pickups, report a miss, understand a bill
          </legend>
          <ul className="grid gap-3 sm:grid-cols-2">
            {DEMO_PERSONAS.map((p) => (
              <li key={p.accountNo} className="flex">
                <Choice
                  choice={p.accountNo}
                  title={`${p.name} · ${p.accountNo}`}
                  detail={p.hint}
                />
              </li>
            ))}
          </ul>
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 font-medium">Staff</legend>
          <ul className="grid gap-3 sm:grid-cols-2">
            {staffRoles.map((r) => (
              <li key={r.choice} className="flex">
                <Choice choice={r.choice} title={r.name} detail={r.body} />
              </li>
            ))}
          </ul>
        </fieldset>
      </form>
    </section>
  );
}
